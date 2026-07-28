import { useEffect, useState } from "react";
import { AlertCircle, FileCheck2, LoaderCircle, LockKeyhole } from "lucide-react";
import { useNavigate } from "react-router";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Button } from "./components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./components/ui/card";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { useAuth } from "./hooks/useAuth";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [twoFactorTicket, setTwoFactorTicket] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { user, login, verifyTwoFactorLogin, isLoading } = useAuth();
  const navigate = useNavigate();
  const requiresTwoFactor = Boolean(twoFactorTicket);
  const waiting = isLoading || isSubmitting;

  useEffect(() => {
    if (!isLoading && user) navigate("/dashboard", { replace: true });
  }, [isLoading, navigate, user]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      if (requiresTwoFactor) {
        await verifyTwoFactorLogin(twoFactorTicket, twoFactorCode);
        navigate("/dashboard", { replace: true });
        return;
      }

      const result = await login(username, password);
      if (result.requiresTwoFactor) {
        setTwoFactorTicket(result.ticket);
        setTwoFactorCode("");
        setPassword("");
        return;
      }
      navigate("/dashboard", { replace: true });
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : "登录失败，请稍后重试";
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetTwoFactorStep = () => {
    setTwoFactorTicket("");
    setTwoFactorCode("");
    setError("");
  };

  return (
    <div className="ticket-login-bg flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-white text-sky-700 shadow-sm ring-1 ring-inset ring-sky-200">
            <FileCheck2 className="size-6" aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">票据管理系统</h1>
          <p className="mt-2 text-sm text-sky-800/55">Invoice Management System</p>
        </div>

        <Card className="gap-5 border-sky-100 bg-white/95 shadow-[0_20px_60px_rgba(71,133,170,0.14)] backdrop-blur">
          <CardHeader>
            <CardTitle className="text-lg text-slate-800">系统登录</CardTitle>
            <CardDescription>
              {requiresTwoFactor ? "请输入验证器 App 中的动态验证码" : "使用认账平台账号登录"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <Alert variant="destructive" className="border-red-100 bg-red-50/70">
                  <AlertCircle className="size-4" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {requiresTwoFactor ? (
                <div className="space-y-2">
                  <Label htmlFor="ticket-two-factor-code">动态验证码</Label>
                  <Input
                    id="ticket-two-factor-code"
                    value={twoFactorCode}
                    onChange={(event) => setTwoFactorCode(event.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6 位验证码"
                    className="border-sky-100 focus-visible:border-sky-400 focus-visible:ring-sky-200"
                    required
                    autoFocus
                  />
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="ticket-username">用户名</Label>
                    <Input
                      id="ticket-username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      autoComplete="username"
                      className="border-sky-100 focus-visible:border-sky-400 focus-visible:ring-sky-200"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ticket-password">密码</Label>
                    <Input
                      id="ticket-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      className="border-sky-100 focus-visible:border-sky-400 focus-visible:ring-sky-200"
                      required
                    />
                  </div>
                </>
              )}

              <Button
                type="submit"
                className="w-full bg-sky-600 text-white hover:bg-sky-700 focus-visible:ring-sky-300"
                disabled={waiting}
              >
                {waiting ? <LoaderCircle className="size-4 animate-spin" /> : <LockKeyhole className="size-4" />}
                {isSubmitting ? "登录中..." : requiresTwoFactor ? "验证并登录" : "登录"}
              </Button>

              {requiresTwoFactor && (
                <Button type="button" variant="ghost" className="w-full text-slate-500" onClick={resetTwoFactorStep} disabled={waiting}>
                  返回账号密码登录
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-xs text-sky-900/40">账号、密码及登录安全策略与认账平台共享</p>
      </div>
    </div>
  );
}
