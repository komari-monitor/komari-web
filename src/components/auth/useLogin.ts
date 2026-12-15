import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ApiError, api, serverMessage } from "@/lib/http";

export type PendingOAuth2FA = {
  username: string;
  provider: string;
};

type UseLoginOptions = {
  /** 登录接口成功后调用（刷新账户、跳转等）；抛错时错误文字显示在表单里 */
  onSuccess: () => Promise<void> | void;
  /** 非 Error 异常时显示的 i18n key */
  requestFailedKey?: string;
  /** 是否在挂载时检测待完成的 OAuth 2FA 挑战（默认开启） */
  checkPendingOAuth2FA?: boolean;
  /** 取消 OAuth 2FA 验证时回调（例如清理 URL query） */
  onCancelOAuth2FA?: () => void;
};

type LoginResponse = {
  status?: string;
  message?: string;
  data?: {
    recovery_code_used?: boolean;
    recovery_codes_remaining?: number;
  };
};

type OAuth2FAStatusResponse = {
  pending?: boolean;
  username?: string;
  provider?: string;
};

/**
 * 用户名 / 密码 / 2FA 与 OAuth 2FA 登录表单的状态与提交逻辑。
 * 服务器返回 requires_2fa（或检测到待完成的 OAuth 2FA Cookie）时切换到 2FA 验证步骤，
 * 支持动态码与恢复码切换。
 */
export function useLogin({
  onSuccess,
  requestFailedKey = "login.request_failed",
  checkPendingOAuth2FA = true,
  onCancelOAuth2FA,
}: UseLoginOptions) {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactor, setTwoFactor] = useState("");
  const [requireTwoFactor, setRequireTwoFactor] = useState(false);
  const [oauthPending, setOauthPending] = useState<PendingOAuth2FA | null>(null);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!checkPendingOAuth2FA) return;
    let active = true;
    api
      .getData<OAuth2FAStatusResponse>("/api/oauth/2fa/status")
      .then((data) => {
        if (!active) return;
        if (data?.pending) {
          setOauthPending({
            username: data.username || "",
            provider: data.provider || "",
          });
          setRequireTwoFactor(true);
          setError("");
        }
      })
      .catch(() => {
        // Ignore network/404 errors when checking optional pending OAuth 2FA state.
      });
    return () => {
      active = false;
    };
  }, [checkPendingOAuth2FA]);

  const setRecoveryMode = (useRecovery: boolean) => {
    setUseRecoveryCode(useRecovery);
    setTwoFactor("");
    setError("");
  };

  const toggleRecoveryCode = () => {
    setRecoveryMode(!useRecoveryCode);
  };

  const goBackToCredentials = () => {
    if (oauthPending) {
      api.delete("/api/oauth/2fa", { expectSuccess: false }).catch(() => undefined);
      setOauthPending(null);
      onCancelOAuth2FA?.();
    }
    setRequireTwoFactor(false);
    setUseRecoveryCode(false);
    setTwoFactor("");
    setError("");
  };

  const login = async (overrideCode?: string) => {
    setBusy(true);
    setError("");
    const submittedCode = (overrideCode ?? twoFactor).trim();
    try {
      let result: LoginResponse | undefined;
      try {
        const twoFaField = submittedCode
          ? useRecoveryCode
            ? { recovery_code: submittedCode }
            : { "2fa_code": submittedCode }
          : {};

        if (oauthPending) {
          result = await api.post<LoginResponse>(
            "/api/oauth/2fa",
            twoFaField,
            { expectSuccess: false },
          );
        } else {
          // 登录接口只看 HTTP 状态，不检查响应体的 status 字段
          result = await api.post<LoginResponse>(
            "/api/login",
            {
              username,
              password,
              ...twoFaField,
            },
            { expectSuccess: false },
          );
        }
      } catch (requestError) {
        if (requestError instanceof ApiError) {
          const message = serverMessage(requestError);
          if (oauthPending) {
            const lower = (message ?? "").toLowerCase();
            if (lower.includes("expired") || lower.includes("no longer valid")) {
              setOauthPending(null);
              setRequireTwoFactor(false);
              setTwoFactor("");
              onCancelOAuth2FA?.();
            }
            throw new Error(message || `HTTP ${requestError.status}`);
          }
          const body = requestError.body as { requires_2fa?: boolean } | null;
          const needsTwoFactor =
            Boolean(body?.requires_2fa) || message === "2FA code is required";
          if (needsTwoFactor && !requireTwoFactor) {
            setRequireTwoFactor(true);
            setError("");
            return;
          }
          if (needsTwoFactor) {
            setRequireTwoFactor(true);
          }
          throw new Error(message || `HTTP ${requestError.status}`);
        }
        throw requestError;
      }

      if (result?.data?.recovery_code_used) {
        toast.warning(
          t("login.recovery_code_used_warning", {
            count: result.data.recovery_codes_remaining ?? 0,
          }),
        );
      }
      if (oauthPending) {
        setOauthPending(null);
      }
      await onSuccess();
    } catch (loginError) {
      setError(
        loginError instanceof Error
          ? loginError.message
          : t(requestFailedKey),
      );
      setErrorSeq((s) => s + 1);
    } finally {
      setBusy(false);
    }
  };

  return {
    username,
    setUsername,
    password,
    setPassword,
    twoFactor,
    setTwoFactor,
    requireTwoFactor,
    oauthPending,
    useRecoveryCode,
    setRecoveryMode,
    toggleRecoveryCode,
    goBackToCredentials,
    error,
    errorSeq,
    busy,
    login,
  };
}
