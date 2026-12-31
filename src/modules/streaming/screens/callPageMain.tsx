/** The entry of `call.html`, the browser call page. It has no part of the app around it. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../../../styles/app.css";
import { CallPage } from "./CallPage";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CallPage />
  </StrictMode>,
);
