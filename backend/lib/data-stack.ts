import * as cdk from 'aws-cdk-lib';
import { aws_dsql as dsql } from 'aws-cdk-lib';
import type { Construct } from 'constructs';

export class AppsDataStack extends cdk.Stack {
  public readonly clusterEndpoint: string;
  public readonly clusterArn: string;
  public readonly clusterIdentifier: string;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const cluster = new dsql.CfnCluster(this, 'AuroraDsqlCluster', {
      deletionProtectionEnabled: true,
      tags: [
        { key: 'Project', value: 'gcastill-apps' },
        { key: 'ManagedBy', value: 'CDK' },
      ],
    });
    cluster.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);

    this.clusterEndpoint = cluster.attrEndpoint;
    this.clusterArn = cluster.attrResourceArn;
    this.clusterIdentifier = cluster.attrIdentifier;

    new cdk.CfnOutput(this, 'DsqlClusterEndpoint', {
      value: this.clusterEndpoint,
    });
    new cdk.CfnOutput(this, 'DsqlClusterIdentifier', {
      value: this.clusterIdentifier,
    });
    new cdk.CfnOutput(this, 'DsqlClusterArn', {
      value: this.clusterArn,
    });
  }
}
