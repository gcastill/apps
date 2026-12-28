import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as authorizers from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import type * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';

export interface ApiStackProps extends cdk.StackProps {
  readonly userPool: cognito.IUserPool;
  readonly mobileClient: cognito.IUserPoolClient;
  readonly webClient: cognito.IUserPoolClient;
  readonly clusterEndpoint: string;
  readonly clusterArn: string;
}

export class AppsApiStack extends cdk.Stack {
  public readonly apiUrl: string;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const apiLogGroup = new logs.LogGroup(this, 'ApiLambdaLogGroup', {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const chessAnalyzeLogGroup = new logs.LogGroup(
      this,
      'ChessAnalyzeLambdaLogGroup',
      {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }
    );

    const chessAnalyzeHandler = new nodejs.NodejsFunction(
      this,
      'ChessAnalyzeHandler',
      {
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        entry: path.join(__dirname, '..', 'lambda', 'chess-analyze.ts'),
        handler: 'handler',
        memorySize: 3008,
        timeout: cdk.Duration.seconds(29),
        logGroup: chessAnalyzeLogGroup,
        environment: {
          DSQL_ENDPOINT: props.clusterEndpoint,
          ALLOWED_EMAILS_PARAM: '/gcastill-apps/allowed-emails',
          GEMINI_API_KEY_PARAM: '/gcastill-apps/gemini-api-key',
          AWS_NODEJS_CONNECTION_REUSE_ENABLED: '1',
        },
        bundling: {
          minify: true,
          sourceMap: true,
          target: 'node22',
          externalModules: ['pg-native'],
          commandHooks: {
            beforeBundling: () => [],
            beforeInstall: () => [],
            afterBundling: (inputDir: string, outputDir: string) => [
              `mkdir -p "${outputDir}/stockfish"`,
              `cp "${inputDir}/node_modules/stockfish/bin/stockfish-19-lite-single.js" "${outputDir}/stockfish/"`,
              `cp "${inputDir}/node_modules/stockfish/bin/stockfish-19-lite-single.wasm" "${outputDir}/stockfish/"`,
            ],
          },
        },
      }
    );

    chessAnalyzeHandler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['dsql:DbConnectAdmin'],
        resources: [props.clusterArn],
      })
    );
    chessAnalyzeHandler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [
          cdk.Stack.of(this).formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: 'gcastill-apps/allowed-emails',
          }),
          cdk.Stack.of(this).formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: 'gcastill-apps/gemini-api-key',
          }),
        ],
      })
    );

    const apiHandler = new nodejs.NodejsFunction(this, 'AppsApiHandler', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      entry: path.join(__dirname, '..', 'lambda', 'handler.ts'),
      handler: 'handler',
      memorySize: 512,
      timeout: cdk.Duration.seconds(30),
      logGroup: apiLogGroup,
      environment: {
        DSQL_ENDPOINT: props.clusterEndpoint,
        ALLOWED_EMAILS_PARAM: '/gcastill-apps/allowed-emails',
        GEMINI_API_KEY_PARAM: '/gcastill-apps/gemini-api-key',
        AWS_NODEJS_CONNECTION_REUSE_ENABLED: '1',
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node22',
        // Exclude optional native pg-native binding so esbuild bundles pg cleanly
        externalModules: ['pg-native'],
      },
    });

    // Least-privilege IAM access to connect to the Aurora DSQL cluster & read email allowlist
    apiHandler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['dsql:DbConnectAdmin'],
        resources: [props.clusterArn],
      })
    );
    apiHandler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [
          cdk.Stack.of(this).formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: 'gcastill-apps/allowed-emails',
          }),
          cdk.Stack.of(this).formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: 'gcastill-apps/gemini-api-key',
          }),
        ],
      })
    );

    const httpApi = new apigwv2.HttpApi(this, 'AppsHttpApi', {
      apiName: 'gcastill-apps-api',
      corsPreflight: {
        allowHeaders: ['Authorization', 'Content-Type'],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.PATCH,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowOrigins: ['*'],
        maxAge: cdk.Duration.days(1),
      },
    });

    const jwtAuthorizer = new authorizers.HttpUserPoolAuthorizer(
      'CognitoJwtAuthorizer',
      props.userPool,
      {
        userPoolClients: [props.mobileClient, props.webClient],
      }
    );

    const lambdaIntegration = new integrations.HttpLambdaIntegration(
      'AppsLambdaIntegration',
      apiHandler
    );

    const chessAnalyzeIntegration = new integrations.HttpLambdaIntegration(
      'ChessAnalyzeIntegration',
      chessAnalyzeHandler
    );

    // Public health check
    httpApi.addRoutes({
      path: '/health',
      methods: [apigwv2.HttpMethod.GET],
      integration: lambdaIntegration,
    });

    // Authenticated routes (Cognito JWT validated at API Gateway)
    const protectedRoutes: ReadonlyArray<{
      readonly path: string;
      readonly methods: apigwv2.HttpMethod[];
    }> = [
      { path: '/me', methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.DELETE] },
      { path: '/me/rest-days', methods: [apigwv2.HttpMethod.PUT] },
      {
        path: '/backups/{appId}',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT],
      },
      {
        path: '/workouts',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/workouts/{id}',
        methods: [apigwv2.HttpMethod.DELETE],
      },
      {
        path: '/ai/chess-weekly',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/ai/chess-daily',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/ai/chess-game',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/ai/chess-rival',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/ai/workout-coach',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/health/weight',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/health/garmin-sync',
        methods: [apigwv2.HttpMethod.POST],
      },
      {
        path: '/health/garmin-standalone',
        methods: [apigwv2.HttpMethod.DELETE],
      },
      {
        path: '/feedback',
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: '/feedback/{id}',
        methods: [apigwv2.HttpMethod.PATCH, apigwv2.HttpMethod.DELETE],
      },
      {
        path: '/trainer/puzzles',
        methods: [apigwv2.HttpMethod.GET],
      },
      {
        path: '/trainer/progress',
        methods: [
          apigwv2.HttpMethod.GET,
          apigwv2.HttpMethod.PUT,
          apigwv2.HttpMethod.DELETE,
        ],
      },
      {
        path: '/trainer/attempts',
        methods: [apigwv2.HttpMethod.POST],
      },
    ];

    for (const route of protectedRoutes) {
      httpApi.addRoutes({
        path: route.path,
        methods: route.methods,
        integration: lambdaIntegration,
        authorizer: jwtAuthorizer,
      });
    }

    httpApi.addRoutes({
      path: '/chess/analyze',
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: chessAnalyzeIntegration,
      authorizer: jwtAuthorizer,
    });

    this.apiUrl = httpApi.apiEndpoint;

    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: this.apiUrl,
    });
  }
}
