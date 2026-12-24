import { Theme } from "@radix-ui/themes";
import TerminalDesktop from "./desktop/TerminalDesktop";

const TerminalPage = () => {
  return (
    <Theme
      appearance="dark"
      className="km-page-terminal fixed inset-0 h-screen w-screen overflow-hidden bg-[#0b0c0f]"
    >
      <TerminalDesktop />
    </Theme>
  );
};

export default TerminalPage;
