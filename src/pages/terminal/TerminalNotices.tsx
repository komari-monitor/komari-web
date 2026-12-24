import { Callout, Flex, IconButton } from "@radix-ui/themes";
import { Cross1Icon } from "@radix-ui/react-icons";
import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { OVERLAY_MOTION } from "@/lib/motion";
import { TablerAlertTriangleFilled } from "@/components/Icones/Tabler";

interface TerminalNoticesProps {
  httpsCalloutOpen: boolean;
  onDismissHttpsCallout: () => void;
}

const TerminalNotices = ({
  httpsCalloutOpen,
  onDismissHttpsCallout,
}: TerminalNoticesProps) => {
  const { t } = useTranslation();

  return (
    <div className="pointer-events-none fixed bottom-14 right-3 z-30 flex max-w-[min(420px,calc(100vw-24px))] justify-end">
      <AnimatePresence initial={false}>
        {httpsCalloutOpen && (
          <motion.div
            key="https-callout"
            initial={OVERLAY_MOTION.enter.initial}
            animate={OVERLAY_MOTION.enter.animate}
            exit={OVERLAY_MOTION.enter.exit}
            transition={OVERLAY_MOTION.enter.transition}
            className="pointer-events-auto"
          >
            <Callout.Root
              color="red"
              size="1"
              className="rounded-[10px] border border-red-800/60 bg-red-950/88 text-xs text-red-200 shadow-[0_12px_32px_rgba(0,0,0,0.48)] backdrop-blur-md"
            >
              <Callout.Icon>
                <TablerAlertTriangleFilled className="text-red-400" />
              </Callout.Icon>
              <Callout.Text className="font-medium leading-4">
                <Flex align="center" justify="between" gap="2">
                  <span>{t("warn_https")}</span>
                  <IconButton
                    variant="soft"
                    color="red"
                    size="1"
                    aria-label={t("common.close", "Close")}
                    className="shrink-0 transition-colors hover:bg-red-500/20"
                    onClick={onDismissHttpsCallout}
                  >
                    <Cross1Icon />
                  </IconButton>
                </Flex>
              </Callout.Text>
            </Callout.Root>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TerminalNotices;
