"use client";

import { Download, Eraser, FlaskConical, MapPin, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Empty, Notice, Page, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message } from "@/lib/api";
import { save } from "@/lib/download";
import { coord, num } from "@/lib/format";
import type { ImageAnalysis } from "@/lib/types";

interface Loaded { file: Blob; name: string; url: string; sample: boolean; data: ImageAnalysis }

export function Vision() {
  const { can, config, go, setFocus } = useArgus();
  const [image, setImage] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const url = image?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const guard = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const analyze = (file: Blob, name: string, sample = false) => guard(async () => {
    const data = await api.upload<ImageAnalysis>("/images/analyze", file);
    setImage({ file, name, sample, data, url: URL.createObjectURL(file) });
  });
  const clean = () => guard(async () => {
    if (!image) return;
    save(await api.uploadBlob("/images/sanitize", image.file), image.name.replace(/(\.\w+)?$/, "-sem-metadados$1"));
  });

  if (!can("image")) return <Page title="ARGUS Vision"><Notice tone="warn">Seu perfil é só de leitura. Entre como Analista para analisar imagens.</Notice></Page>;
  const d = image?.data;
  return (
    <Page title="ARGUS Vision" intro="Lê metadados e características do arquivo. A imagem é processada na memória do seu servidor: não é gravada nem enviada a terceiros, e não há reconhecimento facial."
      actions={<Button disabled={busy} onClick={() => guard(async () => analyze(await api.blob("/images/sample"), "exemplo.jpg", true))}><FlaskConical size={16} />Usar imagem de exemplo</Button>}>
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void analyze(f, f.name); }}
        className={`flex cursor-pointer flex-col items-center gap-1 border border-dashed p-6 text-center focus-within:border-volt-ink ${over ? "border-volt bg-volt/10" : "border-edge bg-panel hover:border-volt"}`}>
        <Upload size={20} className="text-volt-ink" />
        <span className="font-medium">{busy ? "Processando…" : "Escolha ou arraste uma imagem"}</span>
        <span className="text-sm text-dim">JPEG, PNG, WebP ou TIFF, até 15 MB</span>
        <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp,image/tiff" className="sr-only" disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void analyze(f, f.name); e.target.value = ""; }} />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      {!image || !d ? <Panel><Empty>O resultado da análise aparece aqui.</Empty></Panel> : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-2">
          <Panel title={image.name} aside={image.sample ? "Imagem fictícia" : `${num(d.size_bytes / 1024)} KB`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.url} alt="Imagem analisada" className="mx-auto max-h-96" />
            <div className="mt-3 flex flex-wrap gap-2">
              {!config.preview && <Button tone="primary" onClick={clean} disabled={busy}><Eraser size={16} />Baixar cópia sem metadados<Download size={16} /></Button>}
              {d.gps && <Button onClick={() => { setFocus({ ...d.gps!, zoom: 5 }); go("map"); }}><MapPin size={16} />Ver local no mapa</Button>}
            </div>
          </Panel>
          <div className="grid content-start gap-4">
            {d.findings.map((f) => <Notice key={f.text} tone={f.level === "warning" ? "warn" : "info"}>{f.text}</Notice>)}
            <Panel title="Metadados">
              <Facts rows={[...Object.entries(d.metadata), ...(d.gps ? [["Local de captura", coord(d.gps.lat, d.gps.lon)] as [string, string]] : [])]} empty="Nenhum metadado encontrado." />
            </Panel>
            <Panel title="Arquivo">
              <Facts rows={[["Formato", d.format], ["Dimensões", `${d.width} × ${d.height}`], ["Modo de cor", d.mode], ["Hash perceptual", d.perceptual_hash], ["SHA-256", d.sha256]]} />
            </Panel>
            <p className="text-sm text-dim">Metadados podem ser alterados ou forjados. Use-os como indício e confirme com outra fonte.</p>
          </div>
        </div>
      )}
    </Page>
  );
}

function Facts({ rows, empty = "" }: { rows: [string, string][]; empty?: string }) {
  if (!rows.length) return <p className="text-dim">{empty}</p>;
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-1.5">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-dim">{k}</dt><dd className="break-all">{v}</dd></div>)}
    </dl>
  );
}
