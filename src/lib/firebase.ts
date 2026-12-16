import { initializeApp, type FirebaseOptions } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const optionalConfigs = import.meta.glob<FirebaseOptions>("/firebase-applet-config.json", {
  eager: true,
  import: "default",
});

const fileConfig = optionalConfigs["/firebase-applet-config.json"];

const firebaseConfig: FirebaseOptions = fileConfig || {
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
