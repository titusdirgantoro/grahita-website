import { api } from "@grahita/api-client";
import { Reporting } from "@grahita/ui";

import { useApi } from "../useApi";

export function ReportingPage() {
  const cabang = useApi<{ nama: string }>("/me/branch");
  return <Reporting endpoint="/reports" api={api} useRequest={useApi} fixedBranch={cabang.data?.nama ?? "Cabang Anda"} />;
}
