import controlDeskLogo from "@/assets/control-desk.png";

/** Assinatura "Desenvolvido por Control Desk" exibida no rodapé. */
export function DevelopedBy({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-2 ${className}`}>
      <span className="text-[11px] text-muted-foreground">Desenvolvido por</span>
      <img
        src={controlDeskLogo}
        alt="Control Desk — Tecnologia e Inovação"
        className="h-7 w-auto"
        loading="lazy"
      />
    </div>
  );
}

export { controlDeskLogo };
