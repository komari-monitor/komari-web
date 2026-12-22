import { useEffect, useRef, useState } from "react";
import { Button, Callout, Card, Container, Flex, Heading, Progress, Text, TextField } from "@radix-ui/themes";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import GuideHeader from "@/components/GuideHeader";
import SensitiveActionDialog, { type SensitiveAction } from "@/components/SensitiveActionDialog";
import { createChunkUploadTask } from "@/lib/chunkUpload";
import { restCredentialResource } from "@/utils/credentialAction";
import { credentialHeader } from "@/utils/credentialHeader";
import LegacyMigration from "./admin/update_1_2_7";
import TelemetryMigration from "./storage_update";

type Mode = "import" | "legacy_history" | "telemetry_storage" | "ready";
type Status = { mode: Mode; instance: string; generation: string };
const modes: ReadonlyArray<Mode> = ["import", "legacy_history", "telemetry_storage", "ready"];
const sources = ["komari125", "upstream", "lite"] as const;
const isUpgrade = (mode: Mode | undefined) => mode === "legacy_history" || mode === "telemetry_storage";

export default function DatabaseMigration() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>();
  const [baseline, setBaseline] = useState<Status>();
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState("");
  const [probeError, setProbeError] = useState(false);
  const [source, setSource] = useState<(typeof sources)[number]>("komari125");
  const [file, setFile] = useState<File>();
  const [installToken, setInstallToken] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [action, setAction] = useState<SensitiveAction | null>(null);
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const read = async () => {
      try {
        const response = await fetch("/api/admin/database-migration/mode", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json();
        const next = body.data as Status | undefined;
        if (body.status !== "success" || !next || !modes.includes(next.mode) ||
            typeof next.instance !== "string" || !next.instance ||
            typeof next.generation !== "string") throw new Error("Invalid migration status");
        if (controller.signal.aborted) return;
        setStatus(next);
        setProbeError(false);
        if (next.mode === "ready" && isUpgrade(status?.mode)) {
          setFinished(true);
        }
        if (baseline && next.instance !== baseline.instance) {
          setBaseline(undefined);
          setFile(undefined);
          setConfirmed(false);
          if (!next.generation || next.generation === baseline.generation) {
            setError(t("migration_center.restore_rejected"));
          } else if (next.mode === "ready") {
            setFinished(true);
          }
        }
      } catch {
        if (!controller.signal.aborted) setProbeError(true);
      } finally {
        // Keep watching during a restart or an upgrade. The idle import form
        // does not need a permanent status request every two seconds.
        if (!controller.signal.aborted && (baseline || isUpgrade(status?.mode) || !status)) {
          timer = window.setTimeout(() => void read(), 2000);
        }
      }
    };
    void read();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [baseline, status?.mode, t]);

  const upload = async (selected: File, current: Status, token?: string, signal?: AbortSignal) => {
    setProgress(0);
    setError("");
    try {
      if (current.mode === "import") {
        const form = new FormData();
        form.append("backup", selected);
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          cancel.current = () => xhr.abort();
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) setProgress(Math.round(100 * event.loaded / event.total));
          };
          xhr.onload = () => {
            let body: { status?: string; message?: string } = {};
            try { body = JSON.parse(xhr.responseText); } catch { /* proxy may reply with HTML */ }
            if (xhr.status >= 200 && xhr.status < 300 && body.status === "success") resolve();
            else reject(new Error(xhr.status === 413 ? t("install.restore_413") : body.message || `HTTP ${xhr.status}`));
          };
          xhr.onerror = () => reject(new Error(t("install.restore_failed")));
          xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
          xhr.open("POST", "/api/install/restore");
          xhr.setRequestHeader("X-Install-Token", installToken.trim());
          xhr.send(form);
        });
      } else if (token && current.mode === "ready") {
        const task = createChunkUploadTask("/api/admin/upload");
        cancel.current = task.cancel;
        signal?.addEventListener("abort", task.cancel, { once: true });
        try { await task.upload("backup", selected, setProgress, { [credentialHeader]: token }); }
        finally { signal?.removeEventListener("abort", task.cancel); }
      } else {
        throw new Error(t("migration_center.unavailable"));
      }
      setBaseline(current);
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) {
        if (token) throw reason;
        setError(reason instanceof Error ? reason.message : t("install.restore_failed"));
      }
    } finally {
      setProgress(undefined);
      cancel.current = undefined;
    }
  };

  const submit = () => {
    if (!file || !status || !confirmed || progress !== undefined || baseline) return;
    if (status.mode === "import") {
      if (!installToken.trim()) return;
      void upload(file, status);
      return;
    }
    if (status.mode === "ready") setAction({
      action: "backup:restore", targets: [],
      resource: restCredentialResource("POST", "/api/admin/upload/init"),
      title: t("migration_center.import"),
      execute: (token, signal) => upload(file, status, token, signal),
    });
  };
  const busy = progress !== undefined || Boolean(action);

  return <main className="min-h-screen bg-[var(--color-background)] px-4 py-6">
    <Container size="3">
      <GuideHeader />
      <Flex direction="column" gap="4" mt="6">
        <Heading>{t("migration_center.title")}</Heading>
        <Text>{t("migration_center.description")}</Text>
        {probeError && !baseline && <Text color="amber" role="status">{t("migration_center.unavailable")}</Text>}
        {baseline ? <Callout.Root><Callout.Text role="status">{t("migration_center.restarting")}</Callout.Text></Callout.Root>
          : finished && status?.mode === "ready" ? <Callout.Root color="green">
            <Callout.Text role="status">{t("migration_center.finished")}</Callout.Text>
            <Button asChild variant="soft"><Link to="/admin">{t("migration_center.admin")}</Link></Button>
          </Callout.Root>
          : status?.mode === "legacy_history" ? <LegacyMigration />
          : status?.mode === "telemetry_storage" ? <TelemetryMigration />
          : status && <>
          <Card>
            <Flex direction="column" gap="3">
              <fieldset disabled={busy}>
                <legend><Text weight="bold">{t("migration_center.source")}</Text></legend>
                {sources.map((item) => <label key={item} className="mr-4 inline-flex items-center gap-2">
                  <input type="radio" name="migration-source" checked={source === item} onChange={() => {
                    setSource(item); setConfirmed(false);
                  }} />
                  {t(`migration_center.sources.${item}.name`)}
                </label>)}
              </fieldset>
              <Text>{t(`migration_center.sources.${source}.description`)}</Text>
              {status.mode === "import" && (
                <label className="block">
                  <Text as="div" weight="bold" mb="1">Install Token</Text>
                  <TextField.Root
                    type="password"
                    value={installToken}
                    disabled={busy}
                    autoComplete="off"
                    className="font-mono"
                    onChange={(event) => {
                      setInstallToken(event.target.value);
                      setError("");
                    }}
                  />
                  <Text as="div" size="1" color="gray" mt="1">
                    Copy from the server startup log or KOMARI_INSTALL_TOKEN
                  </Text>
                </label>
              )}
              <label className="block">
                <Text as="div" weight="bold" mb="1">{t("migration_center.file")}</Text>
                <input type="file" accept=".zip,application/zip" disabled={busy} onChange={(event) => {
                  setFile(event.target.files?.[0]); setConfirmed(false); setError("");
                }} />
              </label>
              <Text size="2" color="gray">{t("migration_center.auto_detect")}</Text>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={confirmed} disabled={!file || busy} onChange={(event) => setConfirmed(event.target.checked)} />
                <Text>{t("migration_center.confirm")}</Text>
              </label>
              {error && <Text role="alert" color="red">{error}</Text>}
              {progress !== undefined && <Progress value={progress} aria-label={t("migration_center.import")} />}
              <Flex gap="3" wrap="wrap">
                <Button onClick={submit} disabled={!file || !confirmed || (status.mode === "import" && !installToken.trim()) || busy || probeError}>{t("migration_center.import")}</Button>
                {progress !== undefined && <Button variant="soft" onClick={() => cancel.current?.()}>{t("common.cancel")}</Button>}
              </Flex>
            </Flex>
          </Card>
          <Button asChild variant="soft"><Link to={status.mode === "ready" ? "/admin" : "/install"}>
            {t(status.mode === "ready" ? "migration_center.admin" : "migration_center.install")}
          </Link></Button>
        </>}
        {isUpgrade(status?.mode) && <Text size="2" color="gray">{t("migration_center.detected")}</Text>}
      </Flex>
    </Container>
    <SensitiveActionDialog request={action} onClose={() => setAction(null)} />
  </main>;
}
