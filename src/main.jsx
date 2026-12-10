import React from "react";
import { createRoot } from "react-dom/client";
import AuthGate from "./AuthGate.jsx";
import TripTracker from "./TripTracker.jsx";

createRoot(document.getElementById("root")).render(
  <AuthGate>
    <TripTracker />
  </AuthGate>
);
