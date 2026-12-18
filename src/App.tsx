import type { ReactNode } from "react";
import {
  BarChart3,
  FileCheck2,
  LogOut,
  ReceiptText,
  RotateCcw,
  Settings,
} from "lucide-react";
import { Navigate, NavLink, Outlet, Route, Routes } from "react-router";
import { Button } from "./components/ui/button";
import { useAuth } from "./hooks/useAuth";
import Login from "./Login";
import DashboardPage from "./pages/DashboardPage";
import GongyiBaobeiSellersPage from "./pages/GongyiBaobeiSellersPage";
import MeituanMerchantDetailPage from "./pages/MeituanMerchantDetailPage";
import MeituanMerchantsPage from "./pages/MeituanMerchantsPage";
import InvoiceFlowConfirmationPage from "./pages/InvoiceFlowConfirmationPage";
import { MeituanConfirmationPage, MeituanReviewPage } from "./pages/MeituanReviewPages";
import MeituanInvoiceDetailPage from "./pages/MeituanInvoiceDetailPage";
import MeituanInvoiceUploadsPage from "./pages/MeituanInvoiceUploadsPage";
import BytedanceInvoiceUploadsPage from "./pages/BytedanceInvoiceUploadsPage";
import GongyiBaobeiInvoiceUploadsPage from "./pages/GongyiBaobeiInvoiceUploadsPage";
import InvoiceRecordsPage from "./pages/InvoiceRecordsPage";
import InvoiceOrderConfirmationPage from "./pages/InvoiceOrderConfirmationPage";
import BytedanceConfirmationPage from "./pages/BytedanceConfirmationPage";
import InvoiceRequestConfirmationPage from "./pages/InvoiceRequestConfirmationPage";
import InvoiceReviewPage from "./pages/InvoiceReviewPage";
import InvoiceSuccessPage from "./pages/InvoiceSuccessPage";
import ManualInvoicePage from "./pages/ManualInvoicePage";
import NewRefundRequestPage from "./pages/NewRefundRequestPage";
import RefundRecordsPage from "./pages/RefundRecordsPage";
import RefundReviewPage from "./pages/RefundReviewPage";
import SettingsPage from "./pages/SettingsPage";

const navigation = [
  { path: "/dashboard", label: "数据面板", icon: BarChart3 },
  { path: "/invoices", label: "开票记录", icon: ReceiptText },
  { path: "/refunds", label: "退款红冲", icon: RotateCcw },
];

const roleLabels: Record<string, string> = {
  admin: "管理员",
  finance: "财务人员",
  operator: "运营人员",
};

function LoadingScreen() {
  return (
    <div className="app-row">
      正在加载票据系统...
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "admin") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function TicketLayout() {
  const { user, logout } = useAuth();

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="app-row-mx-auto">
          <NavLink to="/dashboard" className="app-nav-link" aria-label="返回数据面板">
            <span className="app-row-flex">
              <FileCheck2 className="icon-medium" aria-hidden="true" />
            </span>
            <span className="app-label">
              <span className="app-label-block">票据管理系统</span>
              <span className="app-label-block-text--11px">Invoice Management</span>
            </span>
          </NavLink>

          <nav className="app-nav" aria-label="主导航">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) => [
                    "app-nav-link-flex",
                    isActive ? "ui-bg-sky-100-text-sky-800" : "app-nav-link-text-slate-600",
                  ].join(" ")}
                >
                  <Icon className="icon-small" aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          {user?.role === "admin" ? (
            <NavLink
              to="/settings"
              className={({ isActive }) => [
                "app-nav-link-flex",
                isActive ? "ui-bg-sky-100-text-sky-800" : "app-nav-link-text-slate-600",
              ].join(" ")}
            >
              <Settings className="icon-small" aria-hidden="true" />
              <span className="sr-only">系统设置</span>
            </NavLink>
          ) : null}

          <div className="app-row-flex-shrink-0">
            <div className="app-container-hidden">
              <p className="app-p">{user?.name || user?.username}</p>
              <p className="help-text">{roleLabels[user?.role || ""] || "系统用户"}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="app-button"
              onClick={() => void logout()}
              aria-label="退出登录"
              title="退出登录"
            >
              <LogOut className="icon-small" />
            </Button>
          </div>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><TicketLayout /></RequireAuth>}>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard/gongyi-baobei" element={<GongyiBaobeiSellersPage />} />
        <Route path="/dashboard/meituan/detail" element={<MeituanMerchantDetailPage />} />
        <Route path="/dashboard/meituan" element={<MeituanMerchantsPage />} />
        <Route path="/invoices" element={<InvoiceRecordsPage />} />
        <Route path="/invoices/:invoiceId/meituan-confirm" element={<MeituanConfirmationPage />} />
        <Route path="/invoices/:invoiceId/meituan-review" element={<MeituanReviewPage />} />
        <Route path="/invoices/:invoiceId/meituan-review/preview/:meituanId" element={<MeituanInvoiceDetailPage />} />
        <Route path="/invoices/meituan" element={<MeituanInvoiceUploadsPage />} />
        <Route path="/invoices/bytedance" element={<BytedanceInvoiceUploadsPage />} />
        <Route path="/invoices/gongyi-baobei" element={<GongyiBaobeiInvoiceUploadsPage />} />
        <Route path="/invoices/new" element={<ManualInvoicePage />} />
        <Route path="/invoices/:invoiceId/request-confirmation" element={<InvoiceRequestConfirmationPage />} />
        <Route path="/invoices/:invoiceId/confirm" element={<InvoiceFlowConfirmationPage />} />
        <Route path="/invoices/:invoiceId/order-confirm" element={<InvoiceOrderConfirmationPage />} />
        <Route path="/invoices/:invoiceId/gongyi-baobei-confirm" element={<BytedanceConfirmationPage gongyi />} />
        <Route path="/invoices/:invoiceId/bytedance-confirm" element={<BytedanceConfirmationPage />} />
        <Route path="/invoices/:invoiceId/review" element={<InvoiceReviewPage />} />
        <Route path="/invoices/:invoiceId/success/meituan/:meituanId" element={<MeituanInvoiceDetailPage />} />
        <Route path="/invoices/:invoiceId/success" element={<InvoiceSuccessPage />} />
        <Route path="/refunds" element={<RefundRecordsPage />} />
        <Route path="/refunds/new" element={<NewRefundRequestPage />} />
        <Route path="/refunds/results/:resultId/review" element={<RefundReviewPage />} />
        <Route path="/settings" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
