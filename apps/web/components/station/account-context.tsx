"use client";

import { createContext, use, type ReactNode } from "react";

interface Account {
  name: string;
}

const AccountContext = createContext<Account | null>(null);

/** Who is signed in, so forms can fill in their name and the header can greet them. */
export function AccountProvider({ account, children }: { account: Account | null; children: ReactNode }) {
  return <AccountContext value={account}>{children}</AccountContext>;
}

export const useAccount = () => use(AccountContext);
