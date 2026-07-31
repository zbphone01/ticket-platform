import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { trpc } from "../providers/trpc";

interface AuthUser {
  id: number;
  username: string;
  name: string | null;
  role: string;
  twoFactorEnabled: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<
    { requiresTwoFactor: true; ticket: string } | { requiresTwoFactor: false }
  >;
  verifyTwoFactorLogin: (ticket: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [localUser, setLocalUser] = useState<AuthUser | null>(null);
  const utils = trpc.useUtils();
  const meQuery = trpc.auth.me.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  const user = localUser ?? meQuery.data ?? null;

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: (data) => {
      if (!data.requiresTwoFactor) {
        setLocalUser(data.user);
        utils.auth.me.setData(undefined, data.user);
        void utils.auth.me.invalidate();
      }
    },
  });
  const verifyMutation = trpc.auth.verifyTwoFactorLogin.useMutation({
    onSuccess: (data) => {
      setLocalUser(data.user);
      utils.auth.me.setData(undefined, data.user);
      void utils.auth.me.invalidate();
    },
  });
  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: () => {
      setLocalUser(null);
      utils.auth.me.setData(undefined, null);
      void utils.invalidate();
    },
  });

  useEffect(() => {
    if (meQuery.isSuccess) setLocalUser(meQuery.data ?? null);
    else if (meQuery.isError) setLocalUser(null);
  }, [meQuery.data, meQuery.isError, meQuery.isSuccess]);

  const login = async (username: string, password: string) => {
    const result = await loginMutation.mutateAsync({ username, password });
    if (result.requiresTwoFactor) {
      return { requiresTwoFactor: true as const, ticket: result.ticket };
    }
    return { requiresTwoFactor: false as const };
  };

  return (
    <AuthContext.Provider value={{
      user,
      isLoading: meQuery.isLoading,
      login,
      verifyTwoFactorLogin: async (ticket, code) => {
        await verifyMutation.mutateAsync({ ticket, code });
      },
      logout: async () => {
        await logoutMutation.mutateAsync();
        setLocalUser(null);
      },
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
