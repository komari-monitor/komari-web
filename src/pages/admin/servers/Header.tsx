import React, { useState } from "react";
import { useNodeDetails } from "@/contexts/NodeDetailsContext";
import { Flex, TextField, Button, Dialog } from "@radix-ui/themes";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import { addClient } from "./api";
import AutoDiscoverySection from "./AutoDiscoverySection";

const Header = ({
  searchTerm,
  setSearchTerm,
  settings,
  settingsLoading,
}: {
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  settings: any;
  settingsLoading: boolean;
}) => {
  const { t } = useTranslation();
  const { refresh } = useNodeDetails();
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const handleAddNode = async (name: string | undefined) => {
    setDialogOpen(true);
    setLoading(true);
    try {
      await addClient(name || "");
      refresh();
    } catch (error) {
      toast.error(
        `${t("common.error", "Error")}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      setLoading(false);
      setDialogOpen(false);
    }
  };
  return (
    <PageHeader
      title={t("admin.nodeTable.nodeList")}
      actions={
        <>
          <TextField.Root
            placeholder={t("admin.nodeTable.searchByName")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}>
            <Dialog.Trigger>
              <Button data-guide="add-node" onClick={() => setDialogOpen(true)}>
                <Plus size={16} />
                {t("admin.nodeTable.addNode")}
              </Button>
            </Dialog.Trigger>
            <Dialog.Content>
              <Dialog.Title>{t("admin.nodeTable.addNode")}</Dialog.Title>
              <TextField.Root
                ref={inputRef}
                placeholder={t("admin.nodeTable.nameOptional")}
              />
              <Flex justify="end" gap="2" mt="4">
                <Button
                  onClick={() => handleAddNode(inputRef.current?.value)}
                  disabled={loading}
                >
                  {t("admin.nodeTable.addNode")}
                </Button>
              </Flex>
              <AutoDiscoverySection
                settings={settings}
                loading={settingsLoading}
              />
            </Dialog.Content>
          </Dialog.Root>
        </>
      }
    />
  );
};

export default Header;
