import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function ForgotPassword() {
  return (
    <div className="min-h-screen grid place-items-center p-4 bg-blue-600">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle>Recuperar senha</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p>Solicite a um Admin Master um link de redefinição para sua conta do DEV. O link vale por 30 minutos e pode ser usado uma vez.</p>
          <a href="/login" className="text-blue-700 underline">Voltar ao login</a>
        </CardContent>
      </Card>
    </div>
  );
}
