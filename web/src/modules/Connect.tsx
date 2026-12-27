"use client";

import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { Building2, CalendarClock, Factory, FileText, Globe, MapPin, Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button, ConfirmButton, Empty, Field, Loaded, ModeBadge, Notice, Panel } from "@/components/ui";
import { useArgus } from "@/context";
import { api, message, useApi } from "@/lib/api";
import type { Entity, Relation } from "@/lib/types";

const KIND: Record<Entity["kind"], { label: string; icon: LucideIcon }> = {
  organization: { label: "Organização", icon: Building2 },
  domain: { label: "Domínio", icon: Globe },
  infrastructure: { label: "Infraestrutura", icon: Factory },
  place: { label: "Lugar", icon: MapPin },
  event: { label: "Evento", icon: CalendarClock },
  document: { label: "Documento", icon: FileText },
};
const CONFIDENCE = { low: "baixa", medium: "média", high: "alta" };
const DASH = { low: "2 5", medium: "8 4", high: undefined };
interface Graph { entities: Entity[]; relations: Relation[] }

export function Connect() {
  const { can } = useArgus();
  const { data, error, reload } = useApi<Graph>("/graph");
  const [selected, setSelected] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const entity = data?.entities.find((e) => e.id === selected);
  const label = (id: string) => data?.entities.find((e) => e.id === id)?.label ?? "?";

  const submit = (path: string) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setFailure(null);
    try {
      await api.post(path, Object.fromEntries(new FormData(form)));
      form.reset();
      await reload();
    } catch (err) { setFailure(message(err)); }
  };
  async function remove() {
    if (!entity) return;
    setFailure(null);
    try { await api.del(`/entities/${entity.id}`); setSelected(null); await reload(); }
    catch (err) { setFailure(message(err)); }
  }

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] overflow-auto max-lg:auto-rows-max lg:grid-cols-[minmax(0,1fr)_340px]">
      <h1 className="sr-only">ARGUS Connect</h1>
      <div className="relative min-h-0 max-lg:h-[62vh]">
        <Loaded data={data} error={error}>{(g) => g.entities.length
          ? <GraphView graph={g} selected={selected} onSelect={setSelected} />
          : <Empty>Cadastre a primeira organização no painel ao lado.</Empty>}</Loaded>
        <p className="pointer-events-none absolute bottom-3 left-3 bg-panel/85 px-2 py-1 text-sm text-dim">
          Linha cheia: confiança alta. Tracejada: média. Pontilhada: baixa.
        </p>
      </div>
      <Panel title={entity ? entity.label : "Mapa de relações"} aside={entity && <ModeBadge mode={entity.mode} />} className="border-y-0 border-r-0">
        <div className="grid gap-4">
          {failure && <Notice tone="error">{failure}</Notice>}
          {entity && data ? (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 [&_dt]:text-dim">
                <dt>Tipo</dt><dd>{KIND[entity.kind].label}</dd>
                <dt>Fonte</dt><dd>{entity.source}</dd>
                {entity.notes && <><dt>Notas</dt><dd>{entity.notes}</dd></>}
              </dl>
              <ul className="divide-y divide-line border-y border-line">
                {data.relations.filter((r) => r.source_id === entity.id || r.target_id === entity.id).map((r) => (
                  <li key={r.id} className="py-2">
                    {label(r.source_id)} <span className="text-dim">{r.label}</span> {label(r.target_id)}
                    <span className="block text-sm text-dim">Confiança {CONFIDENCE[r.confidence]}. {r.source}</span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setSelected(null)}>Voltar</Button>
                {can("write") && <ConfirmButton onConfirm={remove}><Trash2 size={16} />Excluir entidade</ConfirmButton>}
              </div>
            </>
          ) : (
            <>
              <p className="text-dim">Relações entre empresas, organizações, domínios e locais. Selecione um item do mapa para ver os detalhes. Pessoas físicas não fazem parte deste módulo.</p>
              {can("write") && (
                <>
                  <form onSubmit={submit("/entities")} className="grid gap-3 border-t border-line pt-3">
                    <h3 className="font-semibold">Nova entidade</h3>
                    <Field label="Nome"><input className="control" name="label" required maxLength={200} /></Field>
                    <Field label="Tipo"><select className="control" name="kind">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
                    <Field label="Fonte pública"><input className="control" name="source" required maxLength={200} placeholder="Link ou documento" /></Field>
                    <Button type="submit" tone="primary">Adicionar entidade</Button>
                  </form>
                  {data && data.entities.length > 1 && (
                    <form onSubmit={submit("/relations")} className="grid gap-3 border-t border-line pt-3">
                      <h3 className="font-semibold">Nova relação</h3>
                      {(["source_id", "target_id"] as const).map((name, i) => (
                        <Field key={name} label={i ? "Para" : "De"}>
                          <select className="control" name={name} defaultValue={data.entities[i].id}>{data.entities.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select>
                        </Field>
                      ))}
                      <Field label="Relação"><input className="control" name="label" required maxLength={200} placeholder="controla, contratou, opera" /></Field>
                      <Field label="Confiança"><select className="control" name="confidence" defaultValue="medium">{Object.entries(CONFIDENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                      <Field label="Fonte pública"><input className="control" name="source" required maxLength={200} /></Field>
                      <Button type="submit" tone="primary">Adicionar relação</Button>
                    </form>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </Panel>
    </div>
  );
}

interface Node extends SimulationNodeDatum { id: string; entity: Entity; x: number; y: number }

function GraphView({ graph, selected, onSelect }: { graph: Graph; selected: string | null; onSelect: (id: string | null) => void }) {
  const nodes = useMemo(() => {
    const list: Node[] = graph.entities.map((entity, i) => ({
      id: entity.id, entity, x: Math.cos(i * 2.4) * 40 * Math.sqrt(i), y: Math.sin(i * 2.4) * 40 * Math.sqrt(i),
    }));
    const ids = new Set(list.map((n) => n.id));
    forceSimulation(list)
      .force("link", forceLink<Node, { source: string; target: string }>(
        graph.relations.filter((r) => ids.has(r.source_id) && ids.has(r.target_id))
          .map((r) => ({ source: r.source_id, target: r.target_id }))).id((n) => n.id).distance(150))
      .force("charge", forceManyBody().strength(-800))
      .force("collide", forceCollide(52))
      .force("x", forceX(0).strength(0.03))
      .force("y", forceY(0).strength(0.09))
      .force("center", forceCenter(0, 0))
      .stop().tick(300);
    return list;
  }, [graph]);

  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; travelled: number } | null>(null);
  useEffect(() => setMoved({}), [nodes]);

  const at = new Map(nodes.map((n) => [n.id, moved[n.id] ?? { x: n.x, y: n.y }]));
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const [x0, y0] = [Math.min(...xs) - 90, Math.min(...ys) - 50];
  const box = `${x0} ${y0} ${Math.max(...xs) + 90 - x0} ${Math.max(...ys) + 70 - y0}`;
  const near = new Set(graph.relations.flatMap((r) =>
    r.source_id === selected ? [r.target_id] : r.target_id === selected ? [r.source_id] : []));

  return (
    <svg ref={svg} viewBox={box} className="size-full touch-none select-none" aria-label="Grafo de relações"
      onPointerMove={(e) => {
        const d = drag.current;
        const m = svg.current?.getScreenCTM();
        if (!d || !m) return;
        d.travelled += Math.abs(e.movementX) + Math.abs(e.movementY);
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
        if (d.travelled > 4) setMoved((old) => ({ ...old, [d.id]: { x: p.x, y: p.y } }));
      }}
      onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}
      onClick={(e) => { if (e.target === svg.current) onSelect(null); }}>
      {graph.relations.map((r) => {
        const [a, b] = [at.get(r.source_id), at.get(r.target_id)];
        if (!a || !b) return null;
        const on = r.source_id === selected || r.target_id === selected;
        return (
          <g key={r.id} opacity={selected && !on ? 0.25 : 1}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={on ? "#7db8ff" : "#4a5a70"} strokeWidth={on ? 2 : 1.4} strokeDasharray={DASH[r.confidence]} />
            <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" fontSize="11" fill="#9aa7b8" stroke="#05070a" strokeWidth="3" paintOrder="stroke">{r.label}</text>
          </g>
        );
      })}
      {nodes.map(({ id, entity }) => {
        const p = at.get(id)!;
        const Icon = KIND[entity.kind].icon;
        const on = id === selected;
        return (
          <g key={id} transform={`translate(${p.x} ${p.y})`} role="button" tabIndex={0} aria-label={`${entity.label}, ${KIND[entity.kind].label}`}
            aria-pressed={on} className="cursor-pointer outline-none [&:focus-visible>circle]:stroke-white" opacity={selected && !on && !near.has(id) ? 0.35 : 1}
            onPointerDown={() => { drag.current = { id, travelled: 0 }; }}
            onClick={() => onSelect(id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(id); } }}>
            <circle r="19" fill={on ? "#0f2b4d" : "#131922"} stroke={on ? "#7db8ff" : "#338ced"} strokeWidth={on ? 2.5 : 1.4}
              strokeDasharray={entity.mode === "simulated" ? "4 3" : undefined} />
            <Icon x={-9} y={-9} size={18} color="#e8edf4" strokeWidth={1.6} />
            <text y="35" textAnchor="middle" fontSize="13" fontWeight="500" fill="#e8edf4" stroke="#05070a" strokeWidth="3" paintOrder="stroke">{entity.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
