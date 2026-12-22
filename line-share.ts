export const registrationUrl='https://naoki51931.github.io/DNMS-ChatRoom/tel/';
export const registrationDescription='DNMS奈央の通話・料金プランのご案内です。利用を希望する場合は、リンクからGoogleログイン後に料金プランをご確認ください。';
export const registrationInvitation=registrationDescription+'\n'+registrationUrl;
export function lineRegistrationShareUrl(mobile:boolean){
 if(mobile)return 'https://line.me/R/share?text='+encodeURIComponent(registrationInvitation);
 return 'https://social-plugins.line.me/lineit/share?url='+encodeURIComponent(registrationUrl)+'&text='+encodeURIComponent(registrationDescription);
}
