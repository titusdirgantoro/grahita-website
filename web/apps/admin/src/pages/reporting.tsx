import { api } from "@grahita/api-client";
import { Reporting } from "@grahita/ui";

import { useSesi } from "../session";
import { useApi } from "../useApi";
import { PenjagaSuperadmin, type Cabang } from "./shell-pages";

export function ReportingPage() {
  const { peran } = useSesi();
  const aktif = peran === "superadmin";
  const cabang = useApi<Cabang[]>("/admin/branches", aktif);
  return (
    <PenjagaSuperadmin>
      {aktif ? <Reporting endpoint="/admin/reports" api={api} useRequest={useApi} branches={cabang.data ?? []} /> : null}
    </PenjagaSuperadmin>
  );
}
