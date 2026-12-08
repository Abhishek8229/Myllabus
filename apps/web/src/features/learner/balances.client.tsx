"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { fetchLimits } from "../../lib/api.ts";
import type { Limits } from "../../lib/api.ts";

const BalanceContext = createContext<{
  balances: Limits | null;
  refreshBalances: (updated?: Limits) => void;
}>({
  balances: null,
  refreshBalances: () => undefined,
});

export function BalanceProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: ReactNode;
}) {
  const [balances, setBalances] = useState<Limits | null>(null);
  const [revision, setRevision] = useState(0);
  const refreshBalances = useCallback((updated?: Limits) => {
    if (updated) setBalances(updated);
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetchLimits().then((response) => {
      if (active && response.ok) setBalances(response.data);
    });
    return () => {
      active = false;
    };
  }, [userId, revision]);

  return (
    <BalanceContext value={{ balances, refreshBalances }}>
      {children}
    </BalanceContext>
  );
}

export const useBalances = () => useContext(BalanceContext);
