type Reminder = {
  company: string;
  email: string | null;
  telefone: string | null;
  descricao: string;
  valor: number;
  vencimento: string;
  grouped?: boolean;
};
export function reminders({
  company,
  email,
  telefone,
  descricao,
  valor,
  vencimento,
  grouped,
}: Reminder) {
  const digits = telefone?.replace(/\D/g, "");
  const phone =
    digits && digits.length > 11 && digits.startsWith("55")
      ? digits
      : `55${digits}`;
  const amount = (valor / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const due = vencimento.split("-").reverse().join("/");
  const message = encodeURIComponent(
    `Olá! Aqui é da empresa ${company}. Passando para lembrar do valor em aberto de ${amount} referente a ${descricao}, com vencimento${grouped ? " mais antigo" : ""} em ${due}. Se já tiver pago, por favor desconsidere esta mensagem. Obrigado!`,
  );
  const links = [];
  if (digits)
    links.push({
      label: "Cobrar por WhatsApp",
      href: `https://wa.me/${phone}?text=${message}`,
      target: "_blank",
      rel: "noopener",
    });
  if (email)
    links.push({
      label: "Cobrar por e-mail",
      href: `mailto:${encodeURIComponent(email).replace("%40", "@")}?subject=${encodeURIComponent(`Lembrete de pagamento — ${company}`)}&body=${message}`,
    });
  return links;
}
