import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ApiError, api, serverMessage } from "@/lib/http";

type UseLoginOptions = {
  /** 登录接口成功后调用（刷新账户、跳转等）；抛错时错误文字显示在表单里 */
  onSuccess: () => Promise<void> | void;
  /** 非 Error 异常时显示的 i18n key */
  requestFailedKey?: string;
};

type LoginResponse = {
  status?: string;
  message?: string;
  data?: {
    recovery_code_used?: boolean;
    recovery_codes_remaining?: number;
  };
};

/**
 * 用户名 / 密码 / 2FA 登录表单的状态与 /api/login 提交。
 * 服务器返回 requires_2fa 时切换到 2FA 验证步骤（不展示报错文案），支持动态码与恢复码切换。
 */
export function useLogin({
  onSuccess,
  requestFailedKey = "login.request_failed",
}: UseLoginOptions) {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactor, setTwoFactor] = useState("");
  const [requireTwoFactor, setRequireTwoFactor] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  const [busy, setBusy] = useState(false);

  const setRecoveryMode = (useRecovery: boolean) => {
    setUseRecoveryCode(useRecovery);
    setTwoFactor("");
    setError("");
  };

  const toggleRecoveryCode = () => {
    setRecoveryMode(!useRecoveryCode);
  };

  const goBackToCredentials = () => {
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
      } catch (requestError) {
        if (requestError instanceof ApiError) {
          const message = serverMessage(requestError);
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
