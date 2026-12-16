import { useState } from "react";
import { Link } from "@tanstack/react-router";

import { api } from "@grahita/api-client";
import {
  Button, Card, CardHead, EmptyState, Modal, Notice, ResultFiles, ResultPagination,
  ResultRows, SkeletonList, type ResultGroup, type ResultFile,
} from "@grahita/ui";

import { useApi } from "../useApi";

const pageSize = 25;

export function BranchResults({ initialId }: { initialId?: string }) {
  const [page, setPage] = useState(0);
  const [fileGroup, setFileGroup] = useState<ResultGroup | null>(null);
  const request = useApi<ResultGroup[]>(initialId
    ? `/results?id=${encodeURIComponent(initialId)}`
    : `/results?limit=${pageSize + 1}&offset=${page * pageSize}`);
  const groups = request.data ?? [];

  return (
    <Card>
      <CardHead title="Hasil cabang" tools={initialId ? <Link to="/pesanan" search={{ tab: "hasil" }}>Lihat semua hasil</Link> : undefined} />
      {request.memuat ? <SkeletonList rows={3} /> : request.galat ? (
        <Notice tone="danger">{request.galat} <Button onClick={request.muatUlang}>Muat ulang</Button></Notice>
      ) : !groups.length ? (
        <EmptyState icon="file-text">{initialId ? "Hasil ini tidak tersedia." : "Belum ada hasil untuk cabang Anda."}</EmptyState>
      ) : (
        <ResultRows groups={groups.slice(0, pageSize)} actions={(group) => (
          <>
            {group.order_id ? <Link to="/pesanan/$id" params={{ id: group.order_id }}>Buka pesanan</Link> : null}
            {group.status_email && group.jumlah_pdf > 0 ? <Button onClick={() => setFileGroup(group)}>Lihat PDF</Button> : null}
          </>
        )} />
      )}
      {!initialId && (page > 0 || groups.length > pageSize) ? (
        <ResultPagination page={page} onChange={setPage} hasNext={groups.length > pageSize} busy={request.memuat} />
      ) : null}
      {fileGroup ? <BranchResultFiles group={fileGroup} onClose={() => setFileGroup(null)} /> : null}
    </Card>
  );
}

function BranchResultFiles({ group, onClose }: { group: ResultGroup; onClose: () => void }) {
  const files = useApi<ResultFile[]>(`/results/${group.id}/files`);
  return (
    <Modal open onClose={onClose} title="PDF hasil resmi" footer={<Button onClick={onClose}>Tutup</Button>}>
      <p><strong>{group.nama}</strong> · {group.produk}</p>
      <ResultFiles files={files.data ?? []} loading={files.memuat} error={files.galat} onRetry={files.muatUlang}
        download={(id) => api.get(`/result-files/${id}/download`)} />
    </Modal>
  );
}
