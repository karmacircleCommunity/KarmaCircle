import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import ReactDOM from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import App from "./App";
import AppLoading from "@components/AppLoading";
import { persistor, store } from "@app/store/store";
import "@styles/index.css";
import SessionBootstrap from "@features/authentication/components/SessionBootstrap";
import { startErrorReporting } from "@utils/ErrorReporting";

startErrorReporting();

const vh = window.innerHeight * 0.01;
document.documentElement.style.setProperty("--vh", `${vh}px`);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <Provider store={store}>
    <HelmetProvider>
      <PersistGate loading={<AppLoading />} persistor={persistor}>
        <SessionBootstrap>
          <App />
        </SessionBootstrap>
        <Analytics />
        <SpeedInsights />
      </PersistGate>
    </HelmetProvider>
  </Provider>,
);
