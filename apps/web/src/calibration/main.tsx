import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CalibrationApp } from "./CalibrationApp";
import "./calibration.css";

const container = document.getElementById("root");
if (!container) throw new Error("Root element #root not found");

createRoot(container).render(
  <StrictMode>
    <CalibrationApp />
  </StrictMode>,
);
