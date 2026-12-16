import * as path from 'node:path';

import * as cdk from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';

const CLAUDE_CALLBACK_URL = 'https://claude.ai/api/mcp/auth_callback';

export interface WhatDidIEatStackProps extends cdk.StackProps {
  /** IANA time zone that decides what "today" means. */
  timeZone: string;
}

export class WhatDidIEatStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: WhatDidIEatStackProps) {
    super(scope, id, props);

    // --- Storage -----------------------------------------------------------
    const table = new dynamodb.Table(this, 'FoodLog', {
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'entryId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      deletionProtection: true,
    });
    // A local (not global) index, so a meal shows up in reads as soon as it is
    // logged. Local indexes can only be added when the table is created.
    table.addLocalSecondaryIndex({
      indexName: 'byEatenAt',
      sortKey: { name: 'eatenAt', type: dynamodb.AttributeType.STRING },
    });

    // --- Sign-in -----------------------------------------------------------
    const userPool = new cognito.UserPool(this, 'Users', {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      passwordPolicy: { minLength: 12 },
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Domain prefixes are unique per region across all AWS customers, so add
    // the first part of this stack's own GUID.
    const stackGuid = cdk.Fn.select(2, cdk.Fn.split('/', cdk.Aws.STACK_ID));
    const domain = userPool.addDomain('Domain', {
      cognitoDomain: {
        domainPrefix: `whatdidieat-${cdk.Fn.select(0, cdk.Fn.split('-', stackGuid))}`,
      },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    const claudeClient = userPool.addClient('ClaudeClient', {
      generateSecret: true,
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID],
        callbackUrls: [CLAUDE_CALLBACK_URL],
      },
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(365),
      preventUserExistenceErrors: true,
    });

    // Managed login shows an error page for a client that has no style.
    new cognito.CfnManagedLoginBranding(this, 'ClaudeLoginStyle', {
      userPoolId: userPool.userPoolId,
      clientId: claudeClient.userPoolClientId,
      useCognitoProvidedValues: true,
    });

    // --- MCP server --------------------------------------------------------
    const mcpFunction = new NodejsFunction(this, 'McpFunction', {
      entry: path.join(__dirname, '..', 'src', 'handler.ts'),
      depsLockFilePath: path.join(__dirname, '..', 'package-lock.json'),
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: cdk.Duration.seconds(15),
      environment: {
        TABLE_NAME: table.tableName,
        TIME_ZONE: props.timeZone,
        USER_POOL_ISSUER: `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`,
        // Comma-separated. Add the mobile app's client here when it has one.
        ALLOWED_CLIENT_IDS: claudeClient.userPoolClientId,
        LOGIN_URL: domain.baseUrl(),
      },
      logGroup: new logs.LogGroup(this, 'McpLogs', {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
    });
    table.grantReadWriteData(mcpFunction);

    const api = new apigw.HttpApi(this, 'Api', {
      apiName: 'whatdidieat',
      createDefaultStage: false,
      defaultIntegration: new HttpLambdaIntegration('McpIntegration', mcpFunction),
    });
    new apigw.HttpStage(this, 'DefaultStage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 20, burstLimit: 40 },
    });

    new cdk.CfnOutput(this, 'McpUrl', { value: `${api.apiEndpoint}/mcp` });
    new cdk.CfnOutput(this, 'ClaudeClientId', { value: claudeClient.userPoolClientId });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
  }
}
