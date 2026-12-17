import { Platform } from 'react-native';

import outputs from './aws-outputs.json';

/**
 * Where the AWS backend is. `npm run deploy` in backend/ writes
 * aws-outputs.json. Nothing in it is secret, and it has to be committed so
 * that EAS builds include it.
 */
type Outputs = {
  WhatDidIEat?: { ApiUrl?: string; LoginUrl?: string; AppClientId?: string };
};

const stack = (outputs as Outputs).WhatDidIEat;

/** Undefined when the backend isn't set up, and on web, which can't sync. */
export const cloud =
  Platform.OS !== 'web' && stack?.ApiUrl && stack.LoginUrl && stack.AppClientId
    ? {
        apiUrl: stack.ApiUrl,
        loginUrl: stack.LoginUrl,
        clientId: stack.AppClientId,
      }
    : undefined;
