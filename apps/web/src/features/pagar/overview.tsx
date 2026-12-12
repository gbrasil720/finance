export type Props = {
  company: string;
  write: boolean;
  edit: boolean;
  approve: boolean;
  admin: boolean;
};
export function Payables(_props: Props) {
  return <h1>Contas a pagar</h1>;
}
