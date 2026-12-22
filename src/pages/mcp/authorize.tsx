import React from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Callout,
  Card,
  Flex,
  Heading,
  Select,
  Switch,
  Text,
} from "@radix-ui/themes";
import {
  AlertTriangle,
  Bot,
  ExternalLink,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
  User,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import ColorSwitch from "@/components/ColorSwitch";
import GapCollapse from "@/components/GapCollapse";
import LanguageSwitch from "@/components/Language";
import ThemeSwitch from "@/components/ThemeSwitch";
import {
  StepUpStatusPill,
  StepUpVerifyDialog,
} from "@/components/auth/TwoFactorStepUp";
import {
  clearStepUpExpiry,
  syncStepUpExpiry,
  useStepUpState,
} from "@/components/auth/stepUpStore";
import { AutoHeight } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import { Skeletonize } from "@/components/ui/skeleton";
import { AccountProvider, useAccount } from "@/contexts/AccountContext";
import { ApiError, api, errorMessage, serverMessage } from "@/lib/http";
import { CONTROL_MOTION, SURFACE_MOTION } from "@/lib/motion";
import { SPACE } from "@/lib/spacing";
import { loginPath } from "@/utils/loginRedirect";
import ScopeSelector from "@/pages/admin/apiKeys/ScopeSelector";
import { type ScopeCatalogItem } from "@/pages/admin/apiKeys/types";

type AuthorizeInfo = {
  client_id: string;
  client_name: string;
  redirect_uri: string;
  redirect_origin: string;
  requested_scopes: string[];
  default_scopes: string[];
  resource: string;
  state: string;
  scopes: ScopeCatalogItem[];
};

type DecisionResponse = {
  redirect_to: string;
};

type ExpirationChoice = "7d" | "30d" | "90d" | "365d" | "never";

const EXPIRATION_DAYS: Record<ExpirationChoice, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "365d": 365,
  never: 0,
};

function isStepUpRequiredError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 401) return false;
  const msg = (serverMessage(err) ?? err.message ?? "").toLowerCase();
  return (
    msg.includes("2fa") ||
    msg.includes("two-factor") ||
    msg.includes("step-up") ||
    msg.includes("step up") ||
    msg.includes("otp") ||
    msg.includes("required")
  );
}

const McpAuthorizeContent = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { account, loading: accountLoading, error: accountError } = useAccount();
  const { isVerified } = useStepUpState();

  const twoFaEnabled = Boolean(account?.["2fa_enabled"]);
  const loginRedirectUrl = React.useMemo(
    () => loginPath("/mcp/authorize", location.search),
    [location.search],
  );

  const [info, setInfo] = React.useState<AuthorizeInfo | null>(null);
  const [infoLoading, setInfoLoading] = React.useState(true);
  const [infoError, setInfoError] = React.useState("");
  const [needsLogin, setNeedsLogin] = React.useState(false);

  const [scopes, setScopes] = React.useState<string[]>([]);
  const [dataMasking, setDataMasking] = React.useState(true);
  const [expiration, setExpiration] = React.useState<ExpirationChoice>("30d");
  const [submitting, setSubmitting] = React.useState<"approve" | "deny" | null>(null);
  const [submitError, setSubmitError] = React.useState("");
  const [stepUpOpen, setStepUpOpen] = React.useState(false);

  React.useEffect(() => {
    if (account?.step_up_expires_at) {
      syncStepUpExpiry(account.step_up_expires_at);
    }
  }, [account?.step_up_expires_at]);

  React.useEffect(() => {
    if (accountLoading) return;
    if (!account?.logged_in || accountError) {
      setNeedsLogin(true);
      return;
    }

    let cancelled = false;
    setInfoLoading(true);
    setInfoError("");
    api
      .getData<AuthorizeInfo>(`/api/mcp/oauth/authorize/info${location.search}`)
      .then((data) => {
        if (cancelled) return;
        setInfo(data);
        const initialScopes =
          data.default_scopes && data.default_scopes.length > 0
            ? data.default_scopes
            : data.requested_scopes && data.requested_scopes.length > 0
              ? data.requested_scopes
              : ["nodes:read"];
        setScopes([...initialScopes]);
        setDataMasking(true);
        setExpiration("30d");
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          setNeedsLogin(true);
          return;
        }
        setInfoError(errorMessage(err, t("apiKeys.oauth.load_failed")));
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [account, accountError, accountLoading, location.search, t]);

  const handleScopesChange = (nextScopes: string[]) => {
    setSubmitError("");
    setScopes(nextScopes);
  };

  const sendDecision = React.useCallback(
    async (approved: boolean) => {
      if (!info) return;
      if (approved && scopes.length === 0) {
        setSubmitError(t("apiKeys.form.scope_required"));
        return;
      }

      setSubmitting(approved ? "approve" : "deny");
      setSubmitError("");
      try {
        const res = await api.postData<DecisionResponse>("/api/mcp/oauth/decision", {
          approved,
          client_id: info.client_id || searchParams.get("client_id") || "",
          redirect_uri: info.redirect_uri || searchParams.get("redirect_uri") || "",
          code_challenge: searchParams.get("code_challenge") ?? "",
          code_challenge_method: searchParams.get("code_challenge_method") ?? "",
          state: info.state ?? searchParams.get("state") ?? "",
          resource: info.resource ?? searchParams.get("resource") ?? "",
          scopes: approved ? scopes : [],
          data_masking: dataMasking,
          ...(approved ? { expires_in_days: EXPIRATION_DAYS[expiration] } : {}),
        });
        if (!res?.redirect_to) {
          throw new Error(t("apiKeys.oauth.decision_failed"));
        }
        window.location.href = res.redirect_to;
      } catch (err) {
        if (approved && isStepUpRequiredError(err)) {
          clearStepUpExpiry();
          setStepUpOpen(true);
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          setNeedsLogin(true);
          return;
        }
        setSubmitError(errorMessage(err, t("apiKeys.oauth.decision_failed")));
      } finally {
        setSubmitting(null);
      }
    },
    [dataMasking, expiration, info, scopes, searchParams, t],
  );

  const handleApproveClick = () => {
    if (scopes.length === 0) {
      setSubmitError(t("apiKeys.form.scope_required"));
      return;
    }
    if (twoFaEnabled && !isVerified) {
      setSubmitError("");
      setStepUpOpen(true);
      return;
    }
    void sendDecision(true);
  };

  if (needsLogin) {
    return <Navigate to={loginRedirectUrl} replace />;
  }

  const pageLoading = accountLoading || infoLoading;

  return (
    <div className="flex min-h-screen items-center justify-center bg-accent-1 px-km-block py-km-hero">
      <div className="fixed right-km-block top-km-block z-10 flex items-center gap-2">
        <ThemeSwitch />
        <ColorSwitch />
        <LanguageSwitch />
      </div>

      <motion.div
        className="w-full max-w-[660px]"
        initial={SURFACE_MOTION.enter.initial}
        animate={SURFACE_MOTION.enter.animate}
        transition={SURFACE_MOTION.enter.transition}
      >
        <Skeletonize loading={pageLoading} label>
          <Card size="3" className="w-full">
            <AutoHeight>
              {!pageLoading && infoError ? (
                <Flex direction="column" gap="4">
                  <Flex align="center" gap="3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-3)] bg-[var(--red-a3)] text-[var(--red-11)]">
                      <ShieldAlert size={20} />
                    </div>
                    <div>
                      <Heading size="5">{t("apiKeys.oauth.error_title")}</Heading>
                      <Text as="p" size="2" color="gray" mt="1">
                        {t("apiKeys.oauth.error_subtitle")}
                      </Text>
                    </div>
                  </Flex>
                  <Callout.Root color="red" size="2">
                    <Callout.Icon>
                      <AlertTriangle size={16} />
                    </Callout.Icon>
                    <Callout.Text>{infoError}</Callout.Text>
                  </Callout.Root>
                  <Flex justify="end">
                    <Button asChild variant="soft">
                      <a href="/admin/api-keys">{t("apiKeys.oauth.back_to_api_keys")}</a>
                    </Button>
                  </Flex>
                </Flex>
              ) : (
                <Flex direction="column" gap="4">
                  <Flex align="start" justify="between" wrap="wrap" gap="3">
                    <Flex align="center" gap="3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-3)] bg-[var(--violet-a3)] text-[var(--violet-11)]">
                        <Bot size={20} />
                      </div>
                      <div>
                        <Flex align="center" gap="2" wrap="wrap">
                          <Heading size="5">{t("apiKeys.oauth.title")}</Heading>
                          <Badge color="violet" variant="soft" size="1">
                            OAuth 2.1
                          </Badge>
                        </Flex>
                        <Text as="p" size="2" color="gray" mt="1">
                          {t("apiKeys.oauth.description", {
                            client: info?.client_name || info?.client_id || "MCP Client",
                          })}
                        </Text>
                      </div>
                    </Flex>
                    <StepUpStatusPill twoFaEnabled={twoFaEnabled} />
                  </Flex>

                  <Card variant="surface" size="2">
                    <Flex direction="column" gap="2">
                      <Flex align="center" justify="between" wrap="wrap" gap="2">
                        <Text size="2" weight="bold">
                          {info?.client_name || "MCP Client"}
                        </Text>
                        <Flex align="center" gap="1">
                          <User size={13} className="text-[var(--gray-10)]" />
                          <Text size="1" color="gray">
                            {account?.username || "—"}
                          </Text>
                        </Flex>
                      </Flex>

                      <Flex direction="column" gap="1" className="text-xs">
                        <Flex align="center" gap="2" wrap="wrap">
                          <Text size="1" color="gray" className="min-w-20">
                            {t("apiKeys.oauth.redirect_label")}:
                          </Text>
                          <Flex align="center" gap="1" className="min-w-0">
                            <ExternalLink size={12} className="shrink-0 text-[var(--accent-11)]" />
                            <code className="break-all rounded bg-[var(--gray-a3)] px-1.5 py-0.5 font-mono text-[var(--gray-12)]">
                              {info?.redirect_origin || info?.redirect_uri || "—"}
                            </code>
                          </Flex>
                        </Flex>
                        {info?.redirect_uri && info.redirect_uri !== info.redirect_origin ? (
                          <Flex align="start" gap="2" wrap="wrap">
                            <Text size="1" color="gray" className="min-w-20">
                              {t("apiKeys.oauth.callback_label")}:
                            </Text>
                            <code className="break-all font-mono text-[11px] text-[var(--gray-10)]">
                              {info.redirect_uri}
                            </code>
                          </Flex>
                        ) : null}
                        <Flex align="center" gap="2" wrap="wrap">
                          <Text size="1" color="gray" className="min-w-20">
                            {t("apiKeys.oauth.client_id_label")}:
                          </Text>
                          <code className="break-all font-mono text-[11px] text-[var(--gray-11)]">
                            {info?.client_id || "—"}
                          </code>
                        </Flex>
                        {info?.resource ? (
                          <Flex align="center" gap="2" wrap="wrap">
                            <Text size="1" color="gray" className="min-w-20">
                              {t("apiKeys.oauth.resource_label")}:
                            </Text>
                            <code className="break-all font-mono text-[11px] text-[var(--gray-11)]">
                              {info.resource}
                            </code>
                          </Flex>
                        ) : null}
                      </Flex>
                    </Flex>
                  </Card>

                  <Flex direction="column" gap="2">
                    <Text size="2" weight="bold">
                      {t("apiKeys.oauth.presets_label")}
                    </Text>
                    <ScopeSelector
                      catalog={info?.scopes ?? []}
                      value={scopes}
                      onChange={handleScopesChange}
                      disabled={submitting !== null}
                      dangerColor="red"
                      requestedScopes={info?.requested_scopes}
                    />
                  </Flex>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Card variant="surface" size="1">
                      <Flex align="center" justify="between" gap="3" className="h-full">
                        <Flex direction="column" gap="1">
                          <Text size="2" weight="bold">
                            {t("apiKeys.form.data_masking")}
                          </Text>
                          <Text size="1" color="gray">
                            {t("apiKeys.oauth.data_masking_hint")}
                          </Text>
                        </Flex>
                        <Switch
                          checked={dataMasking}
                          onCheckedChange={setDataMasking}
                          disabled={submitting !== null}
                        />
                      </Flex>
                    </Card>

                    <Card variant="surface" size="1">
                      <Flex direction="column" gap="1">
                        <Text size="2" weight="bold">
                          {t("apiKeys.oauth.expiration_label")}
                        </Text>
                        <Select.Root
                          value={expiration}
                          onValueChange={(val) => setExpiration(val as ExpirationChoice)}
                          disabled={submitting !== null}
                        >
                          <Select.Trigger />
                          <Select.Content>
                            <Select.Item value="7d">{t("apiKeys.form.expiration_7d")}</Select.Item>
                            <Select.Item value="30d">{t("apiKeys.form.expiration_30d")}</Select.Item>
                            <Select.Item value="90d">{t("apiKeys.form.expiration_90d")}</Select.Item>
                            <Select.Item value="365d">
                              {t("apiKeys.form.expiration_365d")}
                            </Select.Item>
                            <Select.Item value="never">
                              {t("apiKeys.form.expiration_never")}
                            </Select.Item>
                          </Select.Content>
                        </Select.Root>
                      </Flex>
                    </Card>
                  </div>

                  <AnimatePresence initial={false}>
                    {submitError ? (
                      <GapCollapse key={submitError} gap={SPACE.block}>
                        <Callout.Root color="red" size="1">
                          <Callout.Icon>
                            <ShieldAlert size={16} />
                          </Callout.Icon>
                          <Callout.Text>{submitError}</Callout.Text>
                        </Callout.Root>
                      </GapCollapse>
                    ) : null}
                  </AnimatePresence>

                  <Flex justify="end" gap="2" pt="1">
                    <Button
                      type="button"
                      variant="soft"
                      color="gray"
                      disabled={submitting !== null}
                      onClick={() => void sendDecision(false)}
                    >
                      {submitting === "deny" ? (
                        <LoaderCircle size={15} className="animate-spin" />
                      ) : null}
                      {t("apiKeys.oauth.deny")}
                    </Button>
                    <MotionButton
                      type="button"
                      whileTap={submitting !== null ? undefined : CONTROL_MOTION.tap}
                      transition={CONTROL_MOTION.transition}
                      disabled={submitting !== null || scopes.length === 0}
                      onClick={handleApproveClick}
                    >
                      {submitting === "approve" ? (
                        <LoaderCircle size={15} className="animate-spin" />
                      ) : (
                        <ShieldCheck size={15} />
                      )}
                      {t("apiKeys.oauth.approve")}
                    </MotionButton>
                  </Flex>

                  <Text size="1" color="gray" align="center">
                    {twoFaEnabled && !isVerified
                      ? t("apiKeys.oauth.two_fa_hint")
                      : t("apiKeys.oauth.manage_hint")}
                  </Text>
                </Flex>
              )}
            </AutoHeight>
          </Card>
        </Skeletonize>
      </motion.div>

      <StepUpVerifyDialog
        open={stepUpOpen}
        onOpenChange={setStepUpOpen}
        onVerified={() => sendDecision(true)}
      />
    </div>
  );
};

const McpAuthorizePage = () => (
  <AccountProvider>
    <McpAuthorizeContent />
  </AccountProvider>
);

export default McpAuthorizePage;
