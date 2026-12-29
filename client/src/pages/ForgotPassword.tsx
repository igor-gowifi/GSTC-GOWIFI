import { AuthLayout } from '@/components/AuthLayout';

export default function ForgotPassword() {
  return (
    <AuthLayout title="Recuperar senha">
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Solicite a um <strong className="font-semibold text-foreground">Admin Master</strong> um link de redefinição para sua conta do DEV.
        O link vale por 30 minutos e pode ser usado uma vez.
      </p>
      <a href="/login" className="mt-8 block text-center text-sm underline underline-offset-4 hover:text-teal-700 dark:hover:text-teal-300">
        Voltar ao login
      </a>
    </AuthLayout>
  );
}
