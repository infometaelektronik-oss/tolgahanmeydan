/// <reference types="vite/client" />

declare module "virtual:tg-firebase-config" {
  export interface PublicFirebaseWebConfig {
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId?: string;
  }

  const config: PublicFirebaseWebConfig | null;
  export default config;
}
