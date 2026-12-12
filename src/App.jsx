import { Suspense, lazy, useEffect } from "react";
import {
  Routes,
  Route,
  useLocation,
  useNavigationType,
  useParams,
  useSearchParams,
  Navigate,
} from "react-router-dom";
import Header from "./components/Header";
import Footer from "./components/Footer";
import Toast from "./components/Toast";
import MobileCartBar from "./components/MobileCartBar";
import HomePage from "./pages/HomePage";
import DiscoverPage from "./pages/DiscoverPage";
import BreakfastPage from "./pages/BreakfastPage";
import { useBreakfast } from "./context/breakfast-context";
import KitchenPage from "./pages/KitchenPage";
import KitchenSwitchDialog from "./components/KitchenSwitchDialog";
import CheckoutPage from "./pages/CheckoutPage";
import CouponsPage from "./pages/CouponsPage";
import OrderSuccessPage from "./pages/OrderSuccessPage";
import PayPage from "./pages/PayPage";
import CollectPage from "./pages/CollectPage";
import ReceiptPage from "./pages/ReceiptPage";
import OrdersPage from "./pages/OrdersPage";
import ProfilePage from "./pages/ProfilePage";
import AboutPage from "./pages/AboutPage";
import PolicyPage from "./pages/PolicyPage";
import ErrorBoundary from "./components/ErrorBoundary";
import { track } from "./lib/track";

/* Its own chunk: a guest who scans a room's QR code never downloads any of the
   admin site. */
const AdminApp = lazy(() => import("./admin/AdminApp"));
/* The accommodation partner's breakfast page, opened by its private link. */
const PartnerApp = lazy(() => import("./partner/PartnerApp"));

/* Where each page was scrolled to, so Back from a kitchen returns the guest
   to the same place in the kitchen list rather than to its top. */
const scrolled = new Map();

function ScrollToTop() {
  const { pathname, search } = useLocation();
  const navType = useNavigationType();
  const key = pathname + search;
  useEffect(() => {
    const y = navType === "POP" ? scrolled.get(key) : undefined;
    window.scrollTo(0, y ?? 0);
    const onScroll = () => scrolled.set(key, window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [key, navType]);
  return null;
}

/* One anonymous page view per route change (lib/track drops staff pages). */
function PageViews() {
  const { pathname } = useLocation();
  useEffect(() => {
    track("page_view");
  }, [pathname]);
  return null;
}

/* Checkout was once a second page after the cart; it is one page now. A
   failed payment still arrives with its reason in the state. */
function LegacyCheckout() {
  const { state } = useLocation();
  return <Navigate to="/cart" replace state={state} />;
}

function LegacyKitchenLink() {
  const { id } = useParams();
  return <Navigate to={`/restaurant/${encodeURIComponent(id)}`} replace />;
}

/* Stickers printed before /menu?id= existed still carry /r/<code>. */
function LegacyRoomLink() {
  const { code } = useParams();
  return <Navigate to={`/menu?id=${encodeURIComponent(code)}`} replace />;
}

/* A room whose accommodation partner has scheduled breakfast (migration 0040):
   scanning its QR in the breakfast hours opens the breakfast, not the menu.
   Only a scan does this -- the link carries ?id= then -- so "Browse the full
   menu" from the breakfast page stays on the menu. The menu is shown while the
   answer is on its way, so no other scan waits for it. */
function MenuEntry() {
  const [params] = useSearchParams();
  const { breakfast } = useBreakfast();
  if (params.get("id") && breakfast?.state === "open") {
    return <Navigate to="/breakfast" replace />;
  }
  return <DiscoverPage />;
}

export default function App() {
  const { pathname } = useLocation();

  /* Like the admin site: its own layout, none of the guest chrome. */
  if (pathname.startsWith("/partner/")) {
    return (
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/partner/:token" element={<PartnerApp />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    );
  }

  /* The admin site has its own layout and none of the guest chrome: no cart,
     no room header, no footer. */
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return (
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/admin/*" element={<AdminApp />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <ScrollToTop />
      <PageViews />
      <Header />
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/menu" element={<MenuEntry />} />
          {/* the breakfast an accommodation partner scheduled for this room */}
          <Route path="/breakfast" element={<BreakfastPage />} />
          <Route path="/restaurant/:id" element={<KitchenPage />} />
          {/* the first address restaurant pages had */}
          <Route path="/kitchen/:id" element={<LegacyKitchenLink />} />
          {/* a room link is /menu?id=<opaque code>; the id resolves to the
              guest house and room (see utils/property) */}
          <Route path="/r/:code" element={<LegacyRoomLink />} />
          <Route path="/cart" element={<CheckoutPage />} />
          <Route path="/cart/coupons" element={<CouponsPage />} />
          <Route path="/checkout" element={<LegacyCheckout />} />
          <Route path="/order/:id" element={<OrderSuccessPage />} />
          {/* cash on delivery: the guest's pay link, and the rider's */}
          <Route path="/pay/:id" element={<PayPage />} />
          <Route path="/collect/:token" element={<CollectPage />} />
          <Route path="/receipt/:id" element={<ReceiptPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/about" element={<AboutPage />} />
          {/* reviewed by Razorpay before live payments; linked from every footer */}
          <Route path="/terms" element={<PolicyPage slug="terms" />} />
          <Route path="/privacy" element={<PolicyPage slug="privacy" />} />
          <Route path="/refunds" element={<PolicyPage slug="refunds" />} />
          <Route path="/delivery" element={<PolicyPage slug="delivery" />} />
          <Route path="/contact" element={<PolicyPage slug="contact" />} />
          <Route path="*" element={<Navigate to="/" replace />} />

        </Routes>
      </ErrorBoundary>
      <Footer />
      <MobileCartBar />
      <KitchenSwitchDialog />
      <Toast />
    </>
  );
}
