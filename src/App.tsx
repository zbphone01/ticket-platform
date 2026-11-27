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
import MeituanMerchantsPage from "./pages/MeituanMerchantsPage";
import InvoiceFlowConfirmationPage from "./pages/InvoiceFlowConfirmationPage";
import MeituanInvoiceUploadsPage from "./pages/MeituanInvoiceUploadsPage";
import InvoiceRecordsPage from "./pages/InvoiceRecordsPage";
import InvoiceOrderConfirmationPage from "./pages/InvoiceOrderConfirmationPage";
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
    <div className="flex min-h-screen items-center justify-center bg-[#f4f9fe] text-sm text-slate-500">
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
    <div className="min-h-screen bg-[#f4f9fe] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-sky-100 bg-white/95 shadow-[0_1px_12px_rgba(74,144,184,0.08)] backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-[1600px] items-center gap-5 px-4 sm:px-6 lg:px-8">
          <NavLink to="/dashboard" className="flex shrink-0 items-center gap-3" aria-label="返回数据面板">
            <span className="flex size-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700 ring-1 ring-inset ring-sky-200">
              <FileCheck2 className="size-5" aria-hidden="true" />
            </span>
            <span className="hidden min-w-0 sm:block">
              <span className="block text-base font-semibold tracking-tight text-slate-900">票据管理系统</span>
              <span className="block text-[11px] text-slate-400">Invoice Management</span>
            </span>
          </NavLink>

          <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-2" aria-label="主导航">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) => [
                    "flex h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2",
                    isActive ? "bg-sky-100 text-sky-800" : "text-slate-600 hover:bg-sky-50 hover:text-sky-700",
                  ].join(" ")}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          {user?.role === "admin" ? (
            <NavLink
              to="/settings"
              className={({ isActive }) => [
                "flex h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2",
                isActive ? "bg-sky-100 text-sky-800" : "text-slate-600 hover:bg-sky-50 hover:text-sky-700",
              ].join(" ")}
            >
              <Settings className="size-4" aria-hidden="true" />
              系统设置
            </NavLink>
          ) : null}

          <div className="flex shrink-0 items-center gap-2 border-l border-sky-100 pl-3 sm:gap-3 sm:pl-5">
            <div className="hidden text-right md:block">
              <p className="max-w-36 truncate text-sm font-medium text-slate-700">{user?.name || user?.username}</p>
              <p className="text-xs text-slate-400">{roleLabels[user?.role || ""] || "系统用户"}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="text-slate-500 hover:bg-sky-50 hover:text-sky-700"
              onClick={() => void logout()}
              aria-label="退出登录"
              title="退出登录"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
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
        <Route path="/dashboard/meituan" element={<MeituanMerchantsPage />} />
        <Route path="/invoices" element={<InvoiceRecordsPage />} />
        <Route path="/invoices/meituan" element={<MeituanInvoiceUploadsPage />} />
        <Route path="/invoices/new" element={<ManualInvoicePage />} />
        <Route path="/invoices/:invoiceId/request-confirmation" element={<InvoiceRequestConfirmationPage />} />
        <Route path="/invoices/:invoiceId/confirm" element={<InvoiceFlowConfirmationPage />} />
        <Route path="/invoices/:invoiceId/order-confirm" element={<InvoiceOrderConfirmationPage />} />
        <Route path="/invoices/:invoiceId/review" element={<InvoiceReviewPage />} />
        <Route path="/invoices/:invoiceId/success/meituan/:meituanId" element={<InvoiceSuccessPage />} />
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
