import { User } from "lucide-react";
import { inicial } from "@/lib/perfil";
import "./FotoPerfil.css";

/** Foto redonda; sem foto, a inicial do nome. Decorativa: quem usa diz em palavras de quem é. */
const FotoPerfil = ({ foto, nome, className = "" }: { foto: string | null; nome: string; className?: string }) => (
  <span className={`fperfil ${className}`} aria-hidden="true">
    {foto ? <img src={foto} alt="" draggable={false} /> : inicial(nome) || <User />}
  </span>
);
export default FotoPerfil;
