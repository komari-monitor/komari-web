import { useEffect } from "react";
import { Badge, Button, Card, Flex, Heading, SegmentedControl, Text } from "@radix-ui/themes";
import { ArrowLeft, LoaderCircle, LogIn, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import LanguageSwitch from "@/components/Language";
import ThemeSwitch from "@/components/ThemeSwitch";
import ColorSwitch from "@/components/ColorSwitch";
import LoginField from "@/components/auth/LoginField";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import { useLogin } from "@/components/auth/useLogin";
import { AccountProvider, useAccount } from "@/contexts/AccountContext";
import { usePublicInfo } from "@/contexts/PublicInfoContext";
import { Skeletonize } from "@/components/ui/skeleton";
import { AutoHeight, SlideSwap } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import GapCollapse from "@/components/GapCollapse";
import { resolveLoginRedirect } from "@/utils/loginRedirect";
import { AnimatePresence, motion } from "motion/react";
import { CONTROL_MOTION, FEEDBACK_MOTION, SURFACE_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";

const AdminLoginPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { account, loading, refresh } = useAccount();
  const { publicInfo, isLoading: publicInfoLoading } = usePublicInfo();
  const redirect = resolveLoginRedirect(searchParams.get("redirect"));
  const {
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
    goBackToCredentials,
    error,
    errorSeq,
    busy,
    login,
  } = useLogin({
    onCancelOAuth2FA: () => {
      if (searchParams.has("oauth_2fa")) {
        const next = new URLSearchParams(searchParams);
        next.delete("oauth_2fa");
        setSearchParams(next, { replace: true });
      }
    },
    onSuccess: async () => {
      await refresh();
      const oauthRedirect = sessionStorage.getItem("oauth_redirect");
      if (oauthRedirect) {
        sessionStorage.removeItem("oauth_redirect");
        navigate(resolveLoginRedirect(oauthRedirect), { replace: true });
        return;
      }
      navigate(redirect, { replace: true });
    },
  });
  const passwordLoginEnabled = !publicInfo?.disable_password_login;
  const oauthEnabled = !!publicInfo?.oauth_enable;
  const showFormSection = passwordLoginEnabled || Boolean(oauthPending);
  const twoFactorReady = useRecoveryCode
    ? twoFactor.trim() !== ""
    : twoFactor.replace(/\D/g, "").length === 6;
  const canSubmit = oauthPending
    ? twoFactorReady
    : passwordLoginEnabled &&
      username.trim() !== "" &&
      password !== "" &&
      (!requireTwoFactor || twoFactorReady);
  const activeIdentityLabel = oauthPending?.username || username.trim();

  useEffect(() => {
    if (!loading && account?.logged_in) {
      navigate(redirect, { replace: true });
    }
  }, [account, loading, navigate, redirect]);

  // 不再整页 early return：登录卡片照常渲染，账户/站点信息未到时 Skeletonize 画骨架（期间 inert，不能提交）
  const pageLoading = loading || publicInfoLoading;
  if (!pageLoading && account?.logged_in) {
    return <Navigate to={redirect} replace />;
  }

  return (
    <div className="km-login-page flex min-h-screen items-center justify-center bg-accent-1 px-km-block py-km-hero">
      <div className="absolute right-km-block top-km-block flex items-center gap-2">
        <ThemeSwitch />
        <ColorSwitch />
        <LanguageSwitch />
      </div>
      {/*
        surface 性格：登录卡片是整页唯一的主舞台，进场沉稳（8px 抬起 + 淡入、弹簧收尾），
        不弹跳，不抢后续表单控件的注意力（Staging）。
      */}
      <motion.div
        className="w-full max-w-[430px]"
        initial={SURFACE_MOTION.enter.initial}
        animate={SURFACE_MOTION.enter.animate}
        transition={SURFACE_MOTION.enter.transition}
      >
        <Skeletonize loading={pageLoading} label>
          <Card size="3" className="km-login-card w-full max-w-[430px]">
            {/* 站点信息到达与步骤切换：卡片高度弹簧顺滑跟随 */}
            <AutoHeight>
              <Flex direction="column" gap="5">
                <div>
                  <Heading size="6">
                    {requireTwoFactor ? t("login.two_factor") : t("login.title")}
                  </Heading>
                  <Text as="p" size="2" color="gray" mt="1">
                    {requireTwoFactor ? t("login.two_factor_hint") : t("login.desc")}
                  </Text>
                </div>

                <form
                  className="km-login-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (canSubmit && !busy) {
                      void login();
                    }
                  }}
                >
                  <Flex direction="column" gap="5">
                    {showFormSection && (
                      <div className="overflow-x-hidden px-0.5 -mx-0.5">
                        <SlideSwap
                          swapKey={requireTwoFactor ? "step-2fa" : "step-credentials"}
                          direction={requireTwoFactor ? 1 : -1}
                        >
                          {requireTwoFactor ? (
                            <Flex direction="column" gap="4">
                              <Flex align="center" justify="between" gap="2">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="1"
                                  disabled={busy}
                                  onClick={goBackToCredentials}
                                >
                                  <ArrowLeft size={14} />
                                  {t("login.back_to_credentials")}
                                </Button>
                                {activeIdentityLabel ? (
                                  <Badge color="gray" variant="soft" size="1">
                                    <ShieldCheck size={12} />
                                    {activeIdentityLabel}
                                  </Badge>
                                ) : null}
                              </Flex>

                              <SegmentedControl.Root
                                size="1"
                                value={useRecoveryCode ? "recovery" : "totp"}
                                onValueChange={(v) => setRecoveryMode(v === "recovery")}
                              >
                                <SegmentedControl.Item value="totp">
                                  {t("login.authenticator_tab")}
                                </SegmentedControl.Item>
                                <SegmentedControl.Item value="recovery">
                                  {t("login.recovery_code")}
                                </SegmentedControl.Item>
                              </SegmentedControl.Root>

                              <div className="overflow-x-hidden px-0.5 -mx-0.5">
                                <SlideSwap
                                  swapKey={useRecoveryCode ? "mode-recovery" : "mode-totp"}
                                  direction={useRecoveryCode ? 1 : -1}
                                >
                                  {useRecoveryCode ? (
                                    <LoginField
                                      label={t("login.recovery_code")}
                                      className="km-login-input font-mono tracking-wider"
                                      value={twoFactor}
                                      onChange={(event) => {
                                        setTwoFactor(event.target.value.toUpperCase());
                                      }}
                                      name="recovery_code"
                                      autoComplete="off"
                                      placeholder="XXXX-XXXX"
                                      disabled={busy}
                                      autoFocus
                                    />
                                  ) : (
                                    <Flex direction="column" align="center" gap="2" py="1">
                                      <OtpCodeInput
                                        name="2fa_code"
                                        value={twoFactor}
                                        onChange={setTwoFactor}
                                        onComplete={(code) => {
                                          void login(code);
                                        }}
                                        disabled={busy}
                                        invalid={Boolean(error)}
                                        errorKey={errorSeq}
                                        autoFocus
                                      />
                                    </Flex>
                                  )}
                                </SlideSwap>
                              </div>

                              <AnimatePresence initial={false}>
                                {error ? (
                                  <GapCollapse key={error} gap={SPACE.block}>
                                    <motion.div
                                      initial={FEEDBACK_MOTION.pop.initial}
                                      animate={FEEDBACK_MOTION.pop.animate}
                                      exit={FEEDBACK_MOTION.pop.exit}
                                      transition={FEEDBACK_MOTION.pop.transition}
                                    >
                                      <Text as="div" size="2" color="red" className="km-login-error">
                                        {error}
                                      </Text>
                                    </motion.div>
                                  </GapCollapse>
                                ) : null}
                              </AnimatePresence>
                            </Flex>
                          ) : (
                            <Flex direction="column" gap="4">
                              <LoginField
                                label={t("login.username")}
                                key={pageLoading ? "loading" : "ready"}
                                className="km-login-input"
                                value={username}
                                onChange={(event) => setUsername(event.target.value)}
                                name="username"
                                autoComplete="username"
                                placeholder="admin"
                                disabled={busy}
                                autoFocus
                              />
                              <LoginField
                                label={t("login.password")}
                                className="km-login-input"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                name="password"
                                type="password"
                                autoComplete="current-password"
                                placeholder={t("login.password_placeholder")}
                                disabled={busy}
                              />
                              <AnimatePresence initial={false}>
                                {error ? (
                                  <GapCollapse key={error} gap={SPACE.block}>
                                    <motion.div
                                      initial={FEEDBACK_MOTION.pop.initial}
                                      animate={FEEDBACK_MOTION.pop.animate}
                                      exit={FEEDBACK_MOTION.pop.exit}
                                      transition={FEEDBACK_MOTION.pop.transition}
                                    >
                                      <Text as="div" size="2" color="red" className="km-login-error">
                                        {error}
                                      </Text>
                                    </motion.div>
                                  </GapCollapse>
                                ) : null}
                              </AnimatePresence>
                            </Flex>
                          )}
                        </SlideSwap>
                      </div>
                    )}

                    {(showFormSection || oauthEnabled) && (
                      <Flex direction="column" gap="2">
                        {showFormSection && (
                          <MotionButton
                            type="submit"
                            className="w-full"
                            whileTap={busy || !canSubmit ? undefined : CONTROL_MOTION.tap}
                            transition={CONTROL_MOTION.transition}
                            disabled={busy || !canSubmit}
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.span
                                key={busy ? "busy" : requireTwoFactor ? "verify" : "idle"}
                                className="inline-flex items-center gap-2"
                                initial={{ opacity: 0, scale: 0.94 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.94 }}
                                transition={CONTROL_MOTION.transition}
                              >
                                {busy ? (
                                  <LoaderCircle size={16} className="animate-spin" />
                                ) : requireTwoFactor ? (
                                  <ShieldCheck size={16} />
                                ) : (
                                  <LogIn size={16} />
                                )}
                                {busy
                                  ? t("loading")
                                  : requireTwoFactor
                                    ? t("common.confirm")
                                    : t("login.title")}
                              </motion.span>
                            </AnimatePresence>
                          </MotionButton>
                        )}
                        {oauthEnabled && !requireTwoFactor && (
                          <MotionButton
                            variant={passwordLoginEnabled ? "soft" : "solid"}
                            className="w-full"
                            whileTap={busy ? undefined : CONTROL_MOTION.tap}
                            transition={CONTROL_MOTION.transition}
                            disabled={busy}
                            type="button"
                            onClick={() => {
                              sessionStorage.setItem("oauth_redirect", redirect);
                              window.location.href = "/api/oauth";
                            }}
                          >
                            {t("login.login_with", {
                              provider:
                                publicInfo?.oauth_provider === "generic"
                                  ? "OAuth"
                                  : publicInfo?.oauth_provider
                                    ? publicInfo.oauth_provider.charAt(0).toUpperCase() +
                                      publicInfo.oauth_provider.slice(1)
                                    : "",
                            })}
                          </MotionButton>
                        )}
                      </Flex>
                    )}
                  </Flex>
                </form>
              </Flex>
            </AutoHeight>
          </Card>
        </Skeletonize>
      </motion.div>
    </div>
  );
};

const AdminLogin = () => (
  <AccountProvider>
    <AdminLoginPage />
  </AccountProvider>
);

export default AdminLogin;
