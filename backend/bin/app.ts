import * as cdk from 'aws-cdk-lib';

import { WhatDidIEatStack } from '../lib/stack';

const app = new cdk.App();

new WhatDidIEatStack(app, 'WhatDidIEat', {
  description: 'What Did I Eat: food log storage and MCP server',
  timeZone: app.node.tryGetContext('timeZone') ?? 'America/New_York',
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
});
