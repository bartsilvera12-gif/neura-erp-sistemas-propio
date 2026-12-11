import PedidoEditor from "./PedidoEditor";

type Props = { params: Promise<{ id: string }> };

/** Detalle/edición de un pedido. */
export default async function PedidoPage({ params }: Props) {
  const { id } = await params;
  return <PedidoEditor pedidoId={id} />;
}
