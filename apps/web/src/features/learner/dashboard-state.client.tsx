"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { fetchDashboard } from "../../lib/api.ts";
import type { ApiResult, DashboardData } from "../../lib/api.ts";

const DashboardContext = createContext<{
  result: ApiResult<DashboardData> | null;
  refresh: () => void;
}>({ result: null, refresh: () => undefined });
export function DashboardProvider({
  userId,
  children,
}: {
  userId: string | null;
  children: ReactNode;
}) {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    userId: string;
    result: ApiResult<DashboardData>;
  } | null>(null);
  const refresh = useCallback(() => {
    setRevision((value) => value + 1);
  }, []);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetchDashboard().then((result) => {
      if (active) setSnapshot({ userId, result });
    });
    return () => {
      active = false;
    };
  }, [userId, revision]);
  return (
    <DashboardContext
      value={{
        result: snapshot?.userId === userId ? snapshot.result : null,
        refresh,
      }}
    >
      {children}
    </DashboardContext>
  );
}
export const useDashboard = () => useContext(DashboardContext);
