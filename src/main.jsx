import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { CartProvider } from "./context/CartProvider.jsx";
import { PropertyProvider } from "./utils/property.js";
import { BreakfastProvider } from "./context/BreakfastProvider.jsx";
import "./index.css";
import "./styles/layout.css";
import "./styles/menu.css";
import "./styles/checkout.css";
import "./styles/discover.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <PropertyProvider>
        <BreakfastProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </BreakfastProvider>
      </PropertyProvider>
    </BrowserRouter>
  </StrictMode>,
);
