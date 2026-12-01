import { useEffect, useState } from "react";
import { AlertCircle, LoaderCircle, LockKeyhole } from "lucide-react";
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
    <div className="ticket-login-bg login-row">
      <div className="ui-w-full-max-w-md">
        <div className="ui-mb-8-text-center">
          <h1 className="page-title">票据管理系统</h1>
          <p className="login-p">Invoice Management System</p>
        </div>

        <Card className="login-card">
          <CardHeader>
            <CardTitle className="ui-text-lg-text-slate-800">系统登录</CardTitle>
            <CardDescription>
              {requiresTwoFactor ? "请输入验证器 App 中的动态验证码" : "使用认账平台账号登录"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="ui-space-y-4">
              {error && (
                <Alert variant="destructive" className="ui-border-red-100-bg-red-50-70">
                  <AlertCircle className="icon-small" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {requiresTwoFactor ? (
                <div className="ui-space-y-2">
                  <Label htmlFor="ticket-two-factor-code">动态验证码</Label>
                  <Input
                    id="ticket-two-factor-code"
                    value={twoFactorCode}
                    onChange={(event) => setTwoFactorCode(event.target.value)}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6 位验证码"
                    className="login-input"
                    required
                    autoFocus
                  />
                </div>
              ) : (
                <>
                  <div className="ui-space-y-2">
                    <Label htmlFor="ticket-username">用户名</Label>
                    <Input
                      id="ticket-username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      autoComplete="username"
                      className="login-input"
                      required
                    />
                  </div>
                  <div className="ui-space-y-2">
                    <Label htmlFor="ticket-password">密码</Label>
                    <Input
                      id="ticket-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      className="login-input"
                      required
                    />
                  </div>
                </>
              )}

              <Button
                type="submit"
                className="login-button"
                disabled={waiting}
              >
                {waiting ? <LoaderCircle className="ui-size-4-animate-spin" /> : <LockKeyhole className="icon-small" />}
                {isSubmitting ? "登录中..." : requiresTwoFactor ? "验证并登录" : "登录"}
              </Button>

              {requiresTwoFactor && (
                <Button type="button" variant="ghost" className="ui-w-full-text-slate-500" onClick={resetTwoFactorStep} disabled={waiting}>
                  返回账号密码登录
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        <p className="login-p-mt-6">账号、密码及登录安全策略与认账平台共享</p>
      </div>
    </div>
  );
}
