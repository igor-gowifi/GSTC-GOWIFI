import { useState } from 'react';
import { signIn } from '@/services/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mustChange, setMustChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mustChange && newPassword !== confirm) {
        setError('As senhas não coincidem.');
        return;
      }
      const result = await signIn(email, password, mustChange ? newPassword : undefined);
      if (result.mustChange) {
        setMustChange(true);
        return;
      }
      window.location.replace('/');
    } catch (err: any) {
      setError(err.message || 'Erro ao fazer login');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">GoWiFi</CardTitle>
          <CardDescription>Gerenciamento de Solicitações Técnicas</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium">
                Email
              </label>
              <Input
                id="email"
                type="email"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={mustChange}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="password" className="text-sm font-medium">
                Senha
              </label>
              <Input
                id="password"
                type="password"
                placeholder="Sua senha"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                readOnly={mustChange}
                required
                disabled={loading}
              />
            </div>
            {error && <div className="text-sm text-red-600">{error}</div>}
            {mustChange && (
              <>
                <p className="text-sm">Defina uma nova senha para acessar o DEV.</p>
                <label htmlFor="newPassword">Nova senha</label>
                <Input id="newPassword" type="password" autoComplete="new-password" required minLength={8}
                  value={newPassword} onChange={event => setNewPassword(event.target.value)} />
                <label htmlFor="confirm">Confirmar nova senha</label>
                <Input id="confirm" type="password" autoComplete="new-password" required minLength={8}
                  value={confirm} onChange={event => setConfirm(event.target.value)} />
              </>
            )}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Entrando...' : mustChange ? 'Alterar senha e entrar' : 'Entrar'}
            </Button>
            <a href="/forgot-password" className="text-sm text-blue-600 hover:underline block text-center">
              Esqueci minha senha
            </a>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
