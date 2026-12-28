export type FitnessAppId = 'c25k' | 'pushup-100' | 'tread-studio';
export type CloudAppId = FitnessAppId | 'chess-stats-hub' | 'chess-trainer';

export const CLOUD_CONFIG = {
  apiBaseUrl: 'https://z57i5c35f4.execute-api.us-east-1.amazonaws.com',
  cognitoDomain: 'https://gcastill-apps-auth.auth.us-east-1.amazoncognito.com',
  mobileClientId: '3km7p9vved3cvts2nv3l9sf451',
  webClientId: '54tkro12ah8gm3pdq4rrccmma3',
  appSchemes: {
    c25k: 'c25k',
    'pushup-100': 'pushup100',
    'tread-studio': 'treadstudio',
    'chess-stats-hub': 'chessstatshub',
    'chess-trainer': 'chesstrainer',
  } as Record<CloudAppId, string>,
} as const;
