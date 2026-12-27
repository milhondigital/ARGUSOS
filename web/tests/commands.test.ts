import { describe, expect, it } from "vitest";
import { subsolar } from "@/components/WorldMap";
import { complete, parse } from "@/lib/commands";
import { regionOf } from "@/lib/regions";

describe("terminal", () => {
  it("entende eventos com acento e plural", () => {
    expect(parse("eventos incêndios")).toEqual({ type: "events", category: "wildfire" });
    expect(parse("EVENTOS vulcao")).toEqual({ type: "events", category: "volcano" });
    expect(parse("eventos xyz").type).toBe("error");
  });
  it("aceita vírgula decimal e rejeita coordenadas impossíveis", () => {
    expect(parse("foco -23,55 -46.63")).toEqual({ type: "focus", lat: -23.55, lon: -46.63 });
    expect(parse("foco 95 10").type).toBe("error");
    expect(parse("foco -23").type).toBe("error");
  });
  it("usa 500 km como raio padrão", () => {
    expect(parse("perto 1 2")).toEqual({ type: "near", lat: 1, lon: 2, km: 500 });
    expect(parse("perto 1 2 abc").type).toBe("error");
  });
  it("abre módulos pelo nome ou apelido", () => {
    expect(parse("abrir mapa")).toEqual({ type: "open", module: "map" });
    expect(parse("abrir argus intel")).toEqual({ type: "open", module: "intel" });
    expect(parse("abrir sentinel")).toEqual({ type: "open", module: "sentinel" });
    expect(parse("abrir").type).toBe("error");
  });
  it("completa só quando não há dúvida", () => {
    expect(complete("stat")).toBe("status ");
    expect(complete("a")).toBe("a");
    expect(complete("abrir vis")).toBe("abrir vision");
  });
});

describe("geografia", () => {
  it("põe o Sol perto do trópico no solstício e do meridiano ao meio-dia UTC", () => {
    const [lon, lat] = subsolar(new Date("2026-06-21T12:00:00Z"));
    expect(Math.abs(lat - 23.44)).toBeLessThan(0.5);
    expect(Math.abs(lon)).toBeLessThan(2);
  });
  it("classifica regiões", () => {
    expect(regionOf(-23.5, -46.6)).toBe("América do Sul");
    expect(regionOf(37.9, 142.1)).toBe("Ásia e Pacífico");
    expect(regionOf(-20.7, 146.9)).toBe("Oceania");
  });
});
