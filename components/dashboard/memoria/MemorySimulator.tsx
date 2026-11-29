"use client";

import { useState, useRef } from "react";
import { RotateCcw, Send, Wrench, ChevronDown, ChevronUp } from "lucide-react";
import type { BrandKey, BrandMemoryData, GeneralMemoryData } from "@/lib/agent/memory-types";
import type { SimulationMessage } from "@/lib/agent/runner";
import { simulateMemoryTurnAction } from "@/app/dashboard/memoria/actions";
import { StatusBadge } from "@/components/ui/BrandBadge";

export interface SimulatorToolCall {
  tool: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

interface SimChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: SimulatorToolCall[];
  latencyMs?: number;
}

export interface SimulatorCampaignOption {
  id: string;
  name: string;
  brand_id: string;
  buttons: string[];
}

interface MemorySimulatorProps {
  brandId: string;
  brandKey: BrandKey;
  brandName: string;
  brandMemory: BrandMemoryData;
  generalMemory: GeneralMemoryData;
  campaigns: SimulatorCampaignOption[];
  onSimulateOverride?: (params: {
    simMessages: SimulationMessage[];
    campaignName?: string | null;
    buttonClicked?: string | null;
  }) => Promise<{ reply: string; toolCallsExecuted: SimulatorToolCall[]; latencyMs: number }>;
}

export function MemorySimulator({
  brandId,
  brandKey,
  brandName,
  brandMemory,
  generalMemory,
  campaigns,
  onSimulateOverride,
}: MemorySimulatorProps) {
  const [simMode, setSimMode] = useState<"new_contact" | "campaign_reply">("new_contact");
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("");
  const [selectedButton, setSelectedButton] = useState<string>("");
  const [messages, setMessages] = useState<SimChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedToolsId, setExpandedToolsId] = useState<string | null>(null);
  const nextIdRef = useRef(0);

  const brandCampaigns = campaigns.filter((c) => c.brand_id === brandId);
  const activeCampaign = brandCampaigns.find((c) => c.id === selectedCampaignId) || brandCampaigns[0] || null;
  const availableButtons =
    activeCampaign && activeCampaign.buttons.length > 0
      ? activeCampaign.buttons
      : ["Quiero agendar", "Más información", "No me interesa"];

  async function handleSend(e?: React.FormEvent, presetText?: string) {
    if (e) e.preventDefault();
    const text = (presetText ?? inputValue).trim();
    if (!text || loading) return;

    nextIdRef.current += 1;
    const userMsg: SimChatMessage = {
      id: `u-${nextIdRef.current}`,
      role: "user",
      content: text,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputValue("");
    setLoading(true);

    try {
      const payloadMsgs: SimulationMessage[] = nextHistory.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const campaignName = simMode === "campaign_reply" ? activeCampaign?.name || `Campaña ${brandName}` : null;
      const buttonClicked =
        simMode === "campaign_reply" ? selectedButton || availableButtons[0] || null : null;

      const res = onSimulateOverride
        ? await onSimulateOverride({
            simMessages: payloadMsgs,
            campaignName,
            buttonClicked,
          })
        : await simulateMemoryTurnAction({
            brandId,
            brandKey,
            brandName,
            brandMemory,
            generalMemory,
            simMessages: payloadMsgs,
            campaignName,
            buttonClicked,
          });

      nextIdRef.current += 1;
      const botMsg: SimChatMessage = {
        id: `a-${nextIdRef.current}`,
        role: "assistant",
        content: res.reply,
        toolCalls: res.toolCallsExecuted,
        latencyMs: res.latencyMs,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (res.toolCallsExecuted.length > 0) {
        setExpandedToolsId(botMsg.id);
      }
    } catch {
      nextIdRef.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${nextIdRef.current}`,
          role: "assistant",
          content: "Error al ejecutar la simulación. Intenta nuevamente.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleReset() {
    setMessages([]);
    setInputValue("");
    setExpandedToolsId(null);
  }

  return (
    <section
      aria-label="Probador del agente"
      className="flex flex-col h-[calc(100vh-148px)] sticky top-4 bg-white border border-[#E5E5E5] rounded-[6px] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#E5E5E5] bg-[#FAFAFA] space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[#0A0A0A]">Probador</h2>
            <StatusBadge tone="neutral">Simulación</StatusBadge>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2 py-1 text-[12px] font-medium text-[#525252] hover:text-[#0A0A0A] border border-[#E5E5E5] rounded-[6px] bg-white"
          >
            <RotateCcw size={16} strokeWidth={1.5} />
            <span>Reiniciar</span>
          </button>
        </div>

        {/* Selector "Simular como" (§7.4) */}
        <div className="space-y-2">
          <label className="block text-[12px] font-medium text-[#525252]">Simular como</label>
          <div className="grid grid-cols-2 border border-[#E5E5E5] rounded-[6px] overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => setSimMode("new_contact")}
              className={`px-2 py-1.5 text-[12px] font-medium transition-colors ${
                simMode === "new_contact"
                  ? "bg-[#0A0A0A] text-white"
                  : "text-[#525252] hover:bg-[#FAFAFA]"
              }`}
            >
              Contacto nuevo
            </button>
            <button
              type="button"
              onClick={() => setSimMode("campaign_reply")}
              className={`px-2 py-1.5 text-[12px] font-medium transition-colors ${
                simMode === "campaign_reply"
                  ? "bg-[#0A0A0A] text-white"
                  : "text-[#525252] hover:bg-[#FAFAFA]"
              }`}
            >
              Respondió campaña
            </button>
          </div>

          {simMode === "campaign_reply" && (
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Campaña a simular"
                value={activeCampaign?.id || ""}
                onChange={(e) => setSelectedCampaignId(e.target.value)}
                className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px] text-[#0A0A0A]"
              >
                {brandCampaigns.length === 0 ? (
                  <option value="">Campaña {brandName} (demo)</option>
                ) : (
                  brandCampaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
              <select
                aria-label="Botón pulsado"
                value={selectedButton || availableButtons[0]}
                onChange={(e) => setSelectedButton(e.target.value)}
                className="h-8 px-2 text-[12px] bg-white border border-[#E5E5E5] rounded-[6px] text-[#0A0A0A]"
              >
                {availableButtons.map((btn) => (
                  <option key={btn} value={btn}>
                    {btn}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Chat thread */}
      <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-[#FAFAFA]">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4">
            <p className="text-[13px] font-medium text-[#0A0A0A]">
              Prueba la memoria de {brandName}
            </p>
            <p className="text-[12px] text-[#525252] mt-1">
              Usa WHATSAPP_DRY_RUN y CALENDAR_DRY_RUN internamente sin escribir hacia afuera.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            const toolsCount = msg.toolCalls?.length ?? 0;
            const isExpanded = expandedToolsId === msg.id;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[90%] rounded-[6px] px-3 py-2 text-[13px] leading-relaxed ${
                    isUser
                      ? "bg-[#0A0A0A] text-white"
                      : "bg-white text-[#0A0A0A] border border-[#E5E5E5]"
                  }`}
                >
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                  {!isUser && msg.latencyMs !== undefined && (
                    <div className="text-[12px] text-[#A3A3A3] mt-1 text-right tabular-nums">
                      {msg.latencyMs} ms
                    </div>
                  )}
                </div>

                {!isUser && toolsCount > 0 && (
                  <div className="mt-1.5 w-full max-w-[90%] border border-[#E5E5E5] rounded-[6px] bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedToolsId(isExpanded ? null : msg.id)}
                      className="w-full px-2.5 py-1.5 flex items-center justify-between text-[12px] font-medium text-[#525252] hover:text-[#0A0A0A] bg-[#FAFAFA]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Wrench size={16} strokeWidth={1.5} />
                        <span>
                          Herramientas llamadas ({toolsCount}):{" "}
                          {msg.toolCalls!.map((t) => t.tool).join(", ")}
                        </span>
                      </span>
                      {isExpanded ? (
                        <ChevronUp size={16} strokeWidth={1.5} />
                      ) : (
                        <ChevronDown size={16} strokeWidth={1.5} />
                      )}
                    </button>
                    {isExpanded && (
                      <div className="p-2.5 space-y-2 border-t border-[#E5E5E5] text-[12px]">
                        {msg.toolCalls!.map((tc, idx) => (
                          <div key={`${tc.tool}-${idx}`} className="p-2 rounded-[4px] bg-[#FAFAFA] border border-[#E5E5E5]">
                            <div className="font-semibold text-[#0A0A0A]">{tc.tool}</div>
                            <div className="text-[#525252] mt-0.5 break-all">
                              Args: {JSON.stringify(tc.args)}
                            </div>
                            <div className="text-[#525252] mt-0.5 break-all">
                              Resultado: {JSON.stringify(tc.result)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => handleSend(e)}
        className="p-3 border-t border-[#E5E5E5] bg-white flex items-center gap-2"
      >
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Escribe un mensaje de prueba..."
          aria-label="Mensaje de prueba"
          className="flex-1 h-9 px-3 text-[13px] bg-white border border-[#E5E5E5] rounded-[6px] text-[#0A0A0A] placeholder-[#A3A3A3] focus:outline-none focus:border-[#0A0A0A]"
        />
        <button
          type="submit"
          disabled={loading || !inputValue.trim()}
          aria-label="Enviar simulación"
          className="h-9 px-3 inline-flex items-center gap-1.5 bg-[#0A0A0A] text-white text-[13px] font-medium rounded-[6px] hover:bg-[#0A0A0A]/90 disabled:opacity-50"
        >
          <Send size={16} strokeWidth={1.5} />
          <span>{loading ? "..." : "Enviar"}</span>
        </button>
      </form>
    </section>
  );
}
