import type { ReactNode } from "react";

export interface AdminShellProps {
  children: ReactNode;
  email: string;
  name: string;
  isAdministrator: boolean;
}
