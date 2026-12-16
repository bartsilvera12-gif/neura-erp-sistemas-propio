import PedidosWebClient from "./PedidosWebClient";

export const metadata = { title: "Pedidos web | Neura ERP" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <PedidosWebClient />;
}
