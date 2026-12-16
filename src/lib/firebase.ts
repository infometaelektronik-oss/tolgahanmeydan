import { initializeApp, type FirebaseOptions } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import virtualConfig from "virtual:tg-firebase-config";

const firebaseConfig: FirebaseOptions = virtualConfig || {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
};

const hasConfig = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
const app = initializeApp(
  hasConfig
    ? firebaseConfig
    : {
        apiKey: "unconfigured",
        authDomain: "localhost",
        projectId: "unconfigured",
      },
);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
