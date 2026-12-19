#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { AppsApiStack } from '../lib/api-stack';
import { AppsAuthStack } from '../lib/auth-stack';
import { AppsDataStack } from '../lib/data-stack';

const app = new cdk.App();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT ?? '985592996164',
  region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};

const authStack = new AppsAuthStack(app, 'AppsAuthStack', {
  env,
  terminationProtection: true,
  domainPrefix: 'gcastill-apps-auth',
});

const dataStack = new AppsDataStack(app, 'AppsDataStack', {
  env,
  terminationProtection: true,
});

new AppsApiStack(app, 'AppsApiStack', {
  env,
  userPool: authStack.userPool,
  mobileClient: authStack.mobileClient,
  webClient: authStack.webClient,
  clusterEndpoint: dataStack.clusterEndpoint,
  clusterArn: dataStack.clusterArn,
});
