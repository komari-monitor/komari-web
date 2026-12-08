import React from "react";
import { useTranslation } from "react-i18next";
import { Badge, Card, Flex, Text } from "@radix-ui/themes";
import { ShieldAlert, ShieldPlus } from "lucide-react";
import { TogglePop } from "@/components/motion";
import { MotionButton } from "@/components/ui/motion-radix";
import { CONTROL_MOTION } from "@/lib/motion";
import TwoFactorSetupDialog from "./TwoFactorSetupDialog";

type TwoFactorDisabledProps = {
  onStatusChanged: () => Promise<void> | void;
};

/** 2FA 未开启：引导弹窗扫码 + 恢复码 */
const TwoFactorDisabled = ({ onStatusChanged }: TwoFactorDisabledProps) => {
  const { t } = useTranslation();
  const [setupOpen, setSetupOpen] = React.useState(false);

  return (
    <Card size="2" className="km-account-2fa-enable w-full max-w-2xl">
      <Flex direction="column" gap="3">
        <Flex align="center" justify="between" gap="3" wrap="wrap">
          <Flex align="center" gap="2">
            <ShieldAlert className="size-5 text-[var(--gray-10)]" />
            <Text size="3" weight="bold">
              {t("account.2fa_disabled")}
            </Text>
          </Flex>
          <TogglePop value="off">
            <Badge color="gray" variant="soft">
              {t("account.two_factor.status_off")}
            </Badge>
          </TogglePop>
        </Flex>

        <Text as="p" size="2" color="gray">
          {t("account.two_factor.disabled_description")}
        </Text>

        <div>
          <MotionButton
            type="button"
            whileTap={CONTROL_MOTION.tap}
            transition={CONTROL_MOTION.transition}
            onClick={() => setSetupOpen(true)}
          >
            <ShieldPlus size={15} />
            {t("account.enable_2fa")}
          </MotionButton>
        </div>
      </Flex>

      <TwoFactorSetupDialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        onEnabled={() => {
          void onStatusChanged();
        }}
      />
    </Card>
  );
};

export default TwoFactorDisabled;
