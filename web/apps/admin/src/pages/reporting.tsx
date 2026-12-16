import { api } from "@grahita/api-client";
import { Reporting } from "@grahita/ui";

import { useSesi } from "../session";
import { useApi } from "../useApi";

export function ReportingPage() {
  const { peran } = useSesi();
  const cabang = useApi<{ id: string; nama: string }[]>(peran === "superadmin" ? "/admin/branches" : "/admin/branch-options");
  return <Reporting endpoint="/admin/reports" api={api} useRequest={useApi} branches={cabang.data ?? []} />;
}
