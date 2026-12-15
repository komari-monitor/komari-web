import Loading from "@/components/loading";
import { Badge, Button, Dialog, Flex, SegmentedControl, Text } from "@radix-ui/themes";
import { ArrowLeft, LogIn, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AnimatePresence } from "motion/react";
import { GapCollapse } from "@/components/GapCollapse";
import { AutoHeight, SlideSwap } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import { CONTROL_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";
import LoginField from "@/components/auth/LoginField";
import OtpCodeInput from "@/components/auth/OtpCodeInput";
import { useLogin } from "@/components/auth/useLogin";

export type RestrictedAuthStatus = {
  oauth_enabled: boolean;
  oauth_provider: string;
  password_login_enabled: boolean;
  logged_in: boolean;
  username?: string;
};

type RestrictedLoginDialogProps = {
  auth: RestrictedAuthStatus | null;
  onAuthenticated: () => Promise<void>;
  requestFailedKey?: string;
};

export default function RestrictedLoginDialog({
  auth,
  onAuthenticated,
  requestFailedKey = "login.request_failed",
}: RestrictedLoginDialogProps) {
  const { t } = useTranslation();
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
    onSuccess: onAuthenticated,
    requestFailedKey,
    checkPendingOAuth2FA: auth !== null && !auth.logged_in,
  });

  const twoFactorReady = useRecoveryCode
    ? twoFactor.trim() !== ""
    : twoFactor.replace(/\D/g, "").length === 6;
  const canSubmit = oauthPending
    ? twoFactorReady
    : username.trim() !== "" &&
      password !== "" &&
      (!requireTwoFactor || twoFactorReady);
  const activeIdentityLabel = oauthPending?.username || username.trim();
  const showForm = Boolean(auth?.password_login_enabled || oauthPending);

  return (
    <Dialog.Root open={auth !== null && !auth.logged_in}>
      <Dialog.Content
        className="km-restricted-login-dialog"
        maxWidth="430px"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <Dialog.Title>
          {requireTwoFactor ? t("login.two_factor") : t("login.title")}
        </Dialog.Title>
        <Dialog.Description size="2" color="gray">
          {requireTwoFactor ? t("login.two_factor_hint") : t("login.desc")}
        </Dialog.Description>

        <AutoHeight className="mt-5">
          <Flex direction="column" gap="2">
            {showForm && (
              <form
                className="km-restricted-login-form flex flex-col gap-km-section"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (canSubmit && !busy) {
                    void login();
                  }
                }}
              >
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
                                id="restricted-login-recovery-code"
                                name="recovery_code"
                                className="font-mono tracking-wider"
                                value={twoFactor}
                                onChange={(event) => setTwoFactor(event.target.value.toUpperCase())}
                                autoComplete="off"
                                placeholder="XXXX-XXXX"
                                disabled={busy}
                                autoFocus
                              />
                            ) : (
                              <Flex direction="column" align="center" gap="2" py="1">
                                <OtpCodeInput
                                  id="restricted-login-2fa-code"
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
                              <Text as="div" size="2" color="red">
                                {error}
                              </Text>
                            </GapCollapse>
                          ) : null}
                        </AnimatePresence>
                      </Flex>
                    ) : (
                      <Flex direction="column" gap="4">
                        <LoginField
                          label={t("login.username")}
                          id="restricted-login-username"
                          name="username"
                          value={username}
                          onChange={(event) => setUsername(event.target.value)}
                          autoComplete="username"
                          autoFocus
                          disabled={busy}
                        />
                        <LoginField
                          label={t("login.password")}
                          id="restricted-login-password"
                          name="password"
                          type="password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          autoComplete="current-password"
                          disabled={busy}
                        />
                        <AnimatePresence initial={false}>
                          {error ? (
                            <GapCollapse key={error} gap={SPACE.block}>
                              <Text as="div" size="2" color="red">
                                {error}
                              </Text>
                            </GapCollapse>
                          ) : null}
                        </AnimatePresence>
                      </Flex>
                    )}
                  </SlideSwap>
                </div>

                <MotionButton
                  type="submit"
                  className="w-full"
                  whileTap={busy || !canSubmit ? undefined : CONTROL_MOTION.tap}
                  transition={CONTROL_MOTION.transition}
                  disabled={busy || !canSubmit}
                >
                  {!busy && (requireTwoFactor ? <ShieldCheck size={16} /> : <LogIn size={16} />)}
                  {busy ? (
                    <Loading compact />
                  ) : requireTwoFactor ? (
                    t("common.confirm")
                  ) : (
                    t("login.title")
                  )}
                </MotionButton>
              </form>
            )}
            {auth?.oauth_enabled && !requireTwoFactor && (
              <MotionButton
                variant={auth.password_login_enabled ? "soft" : "solid"}
                className="w-full"
                whileTap={busy ? undefined : CONTROL_MOTION.tap}
                transition={CONTROL_MOTION.transition}
                onClick={() => {
                  window.location.href = "/api/oauth";
                }}
              >
                {t("login.login_with", {
                  provider: auth.oauth_provider || "OAuth",
                })}
              </MotionButton>
            )}
          </Flex>
        </AutoHeight>
      </Dialog.Content>
    </Dialog.Root>
  );
}
