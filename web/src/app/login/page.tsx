import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <main>
      <h1>ログイン</h1>
      <LoginForm next={next ?? "/"} />
    </main>
  );
}
