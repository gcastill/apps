import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';

export interface AuthStackProps extends cdk.StackProps {
  readonly domainPrefix: string;
}

export class AppsAuthStack extends cdk.Stack {
  public readonly userPool: cognito.UserPool;
  public readonly mobileClient: cognito.UserPoolClient;
  public readonly webClient: cognito.UserPoolClient;
  public readonly cognitoDomainUrl: string;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id, props);

    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'gcastill-apps-users',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
        fullname: { required: false, mutable: true },
      },
      passwordPolicy: {
        minLength: 10,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Enforce SSM email allowlist (/gcastill-apps/allowed-emails) on every sign-up & login
    const allowedEmailsParamArn = cdk.Stack.of(this).formatArn({
      service: 'ssm',
      resource: 'parameter',
      resourceName: 'gcastill-apps/allowed-emails',
    });

    const authGateLogGroup = new logs.LogGroup(this, 'AuthGateLogGroup', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const authGateFn = new nodejs.NodejsFunction(this, 'AuthGateLambda', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      entry: path.join(__dirname, '..', 'lambda', 'pre-auth.ts'),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.seconds(5),
      logGroup: authGateLogGroup,
      environment: {
        ALLOWED_EMAILS_PARAM: '/gcastill-apps/allowed-emails',
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node22',
      },
    });

    authGateFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [allowedEmailsParamArn],
      })
    );

    this.userPool.addTrigger(cognito.UserPoolOperation.PRE_SIGN_UP, authGateFn);
    this.userPool.addTrigger(
      cognito.UserPoolOperation.PRE_AUTHENTICATION,
      authGateFn
    );
    this.userPool.addTrigger(
      cognito.UserPoolOperation.PRE_TOKEN_GENERATION,
      authGateFn
    );

    const domain = this.userPool.addDomain('ManagedLoginDomain', {
      cognitoDomain: {
        domainPrefix: props.domainPrefix,
      },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    this.cognitoDomainUrl = domain.baseUrl();

    // Public PKCE client for Expo mobile apps (NO client secret)
    this.mobileClient = this.userPool.addClient('MobileAppClient', {
      userPoolClientName: 'apps-mobile-pkce',
      generateSecret: false,
      authFlows: {
        userSrp: true,
      },
      oAuth: {
        flows: {
          authorizationCodeGrant: true,
        },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
        ],
        callbackUrls: [
          'c25k://auth',
          'pushup100://auth',
          'treadstudio://auth',
          'chessstatshub://auth',
          'chesstrainer://auth',
          'exp://localhost:8081/--/auth',
          'exp://localhost:8082/--/auth',
          'exp://localhost:8083/--/auth',
          'exp://localhost:8084/--/auth',
          'exp://localhost:8086/--/auth',
        ],
        logoutUrls: [
          'c25k://auth',
          'pushup100://auth',
          'treadstudio://auth',
          'chessstatshub://auth',
          'chesstrainer://auth',
          'exp://localhost:8081/--/auth',
          'exp://localhost:8082/--/auth',
          'exp://localhost:8083/--/auth',
          'exp://localhost:8084/--/auth',
          'exp://localhost:8086/--/auth',
        ],
      },
      supportedIdentityProviders: [
        cognito.UserPoolClientIdentityProvider.COGNITO,
        cognito.UserPoolClientIdentityProvider.GOOGLE,
      ],
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
      enableTokenRevocation: true,
      preventUserExistenceErrors: true,
    });

    // Public PKCE client for web apps (chess-stats-hub + Expo web exports)
    this.webClient = this.userPool.addClient('WebAppClient', {
      userPoolClientName: 'apps-web-pkce',
      generateSecret: false,
      authFlows: {
        userSrp: true,
      },
      oAuth: {
        flows: {
          authorizationCodeGrant: true,
        },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
        ],
        callbackUrls: [
          'http://localhost:8000/',
          'http://localhost:8081/',
          'http://localhost:8082/',
          'http://localhost:8083/',
          'http://localhost:8084',
          'http://localhost:8084/',
          'http://localhost:8086',
          'http://localhost:8086/',
          'https://chess-stats-hub.pages.dev',
          'https://chess-stats-hub.pages.dev/',
          'https://chess-stats-hub.twistedmixes.workers.dev',
          'https://chess-stats-hub.twistedmixes.workers.dev/',
          'https://chess-trainer.twistedmixes.workers.dev',
          'https://chess-trainer.twistedmixes.workers.dev/',
          'https://fitness-apps.twistedmixes.workers.dev/delete-account.html',
        ],
        logoutUrls: [
          'http://localhost:8000/',
          'http://localhost:8081/',
          'http://localhost:8082/',
          'http://localhost:8083/',
          'http://localhost:8084',
          'http://localhost:8084/',
          'http://localhost:8086',
          'http://localhost:8086/',
          'https://chess-stats-hub.pages.dev',
          'https://chess-stats-hub.pages.dev/',
          'https://chess-stats-hub.twistedmixes.workers.dev',
          'https://chess-stats-hub.twistedmixes.workers.dev/',
          'https://chess-trainer.twistedmixes.workers.dev',
          'https://chess-trainer.twistedmixes.workers.dev/',
          'https://fitness-apps.twistedmixes.workers.dev/delete-account.html',
        ],
      },
      supportedIdentityProviders: [
        cognito.UserPoolClientIdentityProvider.COGNITO,
        cognito.UserPoolClientIdentityProvider.GOOGLE,
      ],
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
      enableTokenRevocation: true,
      preventUserExistenceErrors: true,
    });

    // Managed Login v2 requires a branding style per app client
    const mobileBranding = new cognito.CfnManagedLoginBranding(
      this,
      'MobileManagedLoginBranding',
      {
        userPoolId: this.userPool.userPoolId,
        clientId: this.mobileClient.userPoolClientId,
        useCognitoProvidedValues: true,
      }
    );
    mobileBranding.node.addDependency(domain);

    const webBranding = new cognito.CfnManagedLoginBranding(
      this,
      'WebManagedLoginBranding',
      {
        userPoolId: this.userPool.userPoolId,
        clientId: this.webClient.userPoolClientId,
        useCognitoProvidedValues: true,
      }
    );
    webBranding.node.addDependency(domain);

    new cdk.CfnOutput(this, 'UserPoolId', {
      value: this.userPool.userPoolId,
    });
    new cdk.CfnOutput(this, 'MobileClientId', {
      value: this.mobileClient.userPoolClientId,
    });
    new cdk.CfnOutput(this, 'WebClientId', {
      value: this.webClient.userPoolClientId,
    });
    new cdk.CfnOutput(this, 'CognitoDomainUrl', {
      value: this.cognitoDomainUrl,
    });
    new cdk.CfnOutput(this, 'GoogleIdpRedirectUri', {
      value: `${this.cognitoDomainUrl}/oauth2/idpresponse`,
      description:
        'Add this Authorized Redirect URI to your Google Cloud OAuth 2.0 Web Client',
    });
  }
}
