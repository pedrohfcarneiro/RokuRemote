# Controle Roku (Android + iPhone)

Controle remoto para a sua Philco Roku TV (PTV50G70R2CSGBL4K). Funciona pelo Wi-Fi, usando a API ECP da Roku (porta 8060).

Recursos: setas/OK, Voltar, Início, Repetir, Opções (*), Buscar, retroceder/play/avançar, volume (segurar repete), mudo,
canal, entradas (TV, HDMI 1-3, AV), ligar/desligar, lista de apps com ícones, teclado para digitar na TV,
e busca automática da TV na rede.

## 1) Ajuste na TV (obrigatório)
Configurações › Sistema › Configurações avançadas do sistema › **Controle por aplicativos móveis** › Acesso à rede = **Padrão** (ou Permissivo).
Para ligar a TV pelo app quando ela está em standby, ative também "Ligar TV por Wi-Fi/rede" / Fast TV Start, se a sua TV tiver a opção.

## 2) Gerar os instaladores (grátis, sem instalar nada no PC)
1. Crie uma conta em github.com e um repositório novo (privado serve).
2. Envie todo o conteúdo desta pasta para o repositório (botão "Add file › Upload files"; a pasta `.github` precisa ir junto).
3. Aba **Actions › Compilar app › Run workflow**. Em uns 5-10 minutos aparecem os arquivos em "Artifacts":
   - **ControleRoku-Android-APK** → `app-debug.apk`
   - **ControleRoku-iPhone-IPA** → `ControleRoku-unsigned.ipa`

## 3) Instalar
- **Android:** passe o `app-debug.apk` para o celular, abra e permita "instalar apps desconhecidos".
- **iPhone:** o iOS só aceita apps assinados. O `.ipa` vem sem assinatura; assine/instale com um Apple ID gratuito usando
  AltStore ou Sideloadly (o app expira em 7 dias e precisa ser reinstalado). Com conta Apple Developer paga (US$ 99/ano)
  dá para distribuir por TestFlight.

Alternativa em computador: Android → abra a pasta `android` no Android Studio › Build › Build APK. iPhone → abra `ios/App/App.xcodeproj` no Xcode (Mac).

## Desenvolvimento
`npm install`, `npm test` (testa o cliente ECP contra uma TV simulada), `npx cap sync`. Requer Node 24 para o Capacitor 9.
A interface está em `www/` (HTML/CSS/JS puro).
