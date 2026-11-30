import logo from "@/BP logo2.png";

interface BpLogoProps {
  className?: string;
}

export function BpLogo({ className }: BpLogoProps) {
  return (
    <img
      src={logo}
      alt="Beneficente Portuguesa do Pará"
      className={className}
      style={{ filter: "brightness(0) invert(1)" }}
    />
  );
}
