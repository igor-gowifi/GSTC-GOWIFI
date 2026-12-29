import { useEffect } from 'react';
import { useRoute, useLocation } from 'wouter';
import { signOutUser, watchSession } from '@/services/auth';
import { DataProvider } from '@/contexts/DataContext';
import { trpc } from '@/lib/trpc';
import Login from '@/pages/Login';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import Dashboard from '@/pages/Dashboard';
import Tecnicos from '@/pages/Tecnicos';
import Solicitacoes from '@/pages/Solicitacoes';
import NovaSolicitacao from '@/pages/NovaSolicitacao';
import Consulta from '@/pages/Consulta';
import DetalheSolicitacao from '@/pages/DetalheSolicitacao';
import DetalheTecnico from '@/pages/DetalheTecnico';
import DetalheEquipamento from '@/pages/DetalheEquipamento';
import Console from '@/pages/Console';
import Usuarios from '@/pages/Usuarios';
import HistoricoEquipamentos from '@/pages/EquipamentosPendentes';
import Perfil from '@/pages/Perfil';
import Navigation from '@/components/Navigation';
import { OverdueNotice } from '@/components/OverdueNotice';
import { canAccessPage } from '@/utils/rolePermissions';
import { ConfiguracaoAP } from '@/pages/unifi/ConfiguracaoAP';


export default function App() {
  const [location, setLocation] = useLocation();
  
  // Route matching
  const [matchDashboard] = useRoute('/');
  const [matchDashboardPath] = useRoute('/dashboard');
  const [matchTecnicos] = useRoute('/tecnicos');
  const [matchDetalheTecnico, tecnicoParams] = useRoute('/tecnicos/:id');
  const [matchSolicitacoes] = useRoute('/solicitacoes');
  const [matchDetalheSolicitacao, params] = useRoute('/detalhes/:id');
  const [matchNovaSolicitacao] = useRoute('/nova-solicitacao');
  const [matchConsulta] = useRoute('/consulta');
  const [matchConsole] = useRoute('/console');
  const [matchUsuarios] = useRoute('/usuarios');
  const [matchHistoricoEquipamentos] = useRoute('/historico-equipamentos');
  const [matchDetalheEquipamento, equipamentoParams] = useRoute('/historico-equipamentos/:id');
  const [matchPerfil] = useRoute('/perfil');
  const [matchLogin] = useRoute('/login');
  const [matchForgotPassword] = useRoute('/forgot-password');
  const [matchResetPassword] = useRoute('/reset-password');
  const [matchUnifi] = useRoute('/unifi');

  // Determine active section from URL
  const getActiveSection = () => {
  if (matchDashboard || matchDashboardPath) return 'dashboard';
  if (matchTecnicos || matchDetalheTecnico) return 'tecnicos';
  if (matchSolicitacoes || matchDetalheSolicitacao) return 'solicitacoes';
  if (matchNovaSolicitacao) return 'nova-solicitacao';
  if (matchConsulta) return 'consulta';
  if (matchConsole) return 'console';
  if (matchUsuarios) return 'usuarios';
  if (matchHistoricoEquipamentos) return 'historico-equipamentos';
  if (matchPerfil) return 'perfil';
  if (matchUnifi) return 'unifi'; // <--- Adicionar aqui
  return 'dashboard';
};

  const activeSection = getActiveSection();
  const detalheSolicitacaoId = matchDetalheSolicitacao ? params?.id : null;

  const { data: user, isLoading: loading } = trpc.auth.me.useQuery(undefined, { retry: false });
  useEffect(() => {
    if (user && !matchResetPassword) return watchSession();
  }, [user?.uid, matchResetPassword]);

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !user &&
        location !== '/login' && location !== '/forgot-password' && location !== '/reset-password') {
      console.log('[App] Redirecting to login - user not authenticated');
      setLocation('/login');
    }
  }, [loading, user, location, setLocation]);

  const handleSectionChange = (section: string) => {
    switch (section) {
      case 'dashboard':
        setLocation('/');
        break;
      case 'tecnicos':
        setLocation('/tecnicos');
        break;
      case 'solicitacoes':
        setLocation('/solicitacoes');
        break;
      case 'nova-solicitacao':
        setLocation('/nova-solicitacao');
        break;
      case 'consulta':
        setLocation('/consulta');
        break;
      case 'console':
        setLocation('/console');
        break;
      case 'usuarios':
        setLocation('/usuarios');
        break;
      case 'historico-equipamentos':
        setLocation('/historico-equipamentos');
        break;
      case 'perfil':
        setLocation('/perfil');
        break;
      case 'unifi':
        setLocation('/unifi');
        break;
      default:
        setLocation('/');
    }
  };

  // Show loading while checking authentication
  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-foreground">Carregando...</p>
        </div>
      </div>
    );
  }

  // Show login page if not authenticated
  if (matchLogin) {
    return <Login />;
  }

  if (matchForgotPassword) {
    return <ForgotPassword />;
  }

  if (matchResetPassword) {
    return <ResetPassword />;
  }

  // If not authenticated and not on a public page, show loading
  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-foreground">Redirecionando...</p>
        </div>
      </div>
    );
  }

  // Check if user has access to current page
  const hasAccess = canAccessPage(user.role as any, activeSection);

  // Main app layout
  return (
    <DataProvider>
      <OverdueNotice key={user.uid} />
      <div className="flex h-screen bg-background">
        <Navigation 
          activeSection={activeSection}
          onSectionChange={handleSectionChange}
          userEmail={user.email}
          userName={user.name}
          userRole={user.role}
          onLogout={() => signOutUser()}
        />
        
        <div className="flex-1 flex flex-col overflow-hidden">
          <main className="flex-1 overflow-auto bg-background text-foreground px-4 md:px-0 pt-16 md:pt-0">
            {!hasAccess && (
              <div className="flex items-center justify-center h-full">
                <div className="text-center">
                  <h1 className="text-2xl font-bold text-foreground mb-4">Acesso Negado</h1>
                  <p className="text-muted-foreground mb-6">Você não tem permissão para acessar esta página.</p>
                  <button
                    onClick={() => setLocation('/')}
                    className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
                  >
                    Voltar ao Dashboard
                  </button>
                </div>
              </div>
            )}
            {hasAccess && (
              <>
                {(matchDashboard || matchDashboardPath) && <Dashboard />}
                {matchTecnicos && !matchDetalheTecnico && <Tecnicos />}
                {matchDetalheTecnico && <DetalheTecnico />}
                {matchSolicitacoes && !matchDetalheSolicitacao && <Solicitacoes />}
                {matchDetalheSolicitacao && <DetalheSolicitacao />}
                {matchNovaSolicitacao && <NovaSolicitacao />}
                {matchConsulta && <Consulta />}
                {matchConsole && <Console />}
                {matchUsuarios && <Usuarios />}
                {matchHistoricoEquipamentos && !matchDetalheEquipamento && <HistoricoEquipamentos />}
                {matchDetalheEquipamento && <DetalheEquipamento />}
                {matchPerfil && <Perfil />}
                {matchUnifi && <ConfiguracaoAP />}
              </>
            )}
          </main>
        </div>
      </div>
    </DataProvider>
  );
}
