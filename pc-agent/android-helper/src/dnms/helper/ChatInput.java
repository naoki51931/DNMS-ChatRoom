package dnms.helper;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.os.Bundle;
import android.view.accessibility.AccessibilityNodeInfo;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.util.List;

public class ChatInput extends Instrumentation {
 private Bundle args;
 @Override public void onCreate(Bundle b){args=b;start();}
 private AccessibilityNodeInfo unique(AccessibilityNodeInfo root,String id){
  List<AccessibilityNodeInfo> nodes=root.findAccessibilityNodeInfosByViewId(id);
  if(nodes.size()!=1)throw new IllegalStateException("Ambiguous or missing UI ID");
  return nodes.get(0);
 }
 private AccessibilityNodeInfo checked(UiAutomation ui,String pkg,String titleId,String title){
  AccessibilityNodeInfo root=ui.getRootInActiveWindow();
  if(root==null||!pkg.contentEquals(root.getPackageName()))throw new IllegalStateException("Wrong app");
  AccessibilityNodeInfo heading=unique(root,titleId);
  if(!title.contentEquals(heading.getText()==null?"":heading.getText()))throw new IllegalStateException("Wrong conversation");
  return root;
 }
 @Override public void onStart(){
  Bundle result=new Bundle();
  try{
   String pkg=args.getString("package"), titleId=args.getString("titleId"), inputId=args.getString("inputId");
   if(!"jp.naver.line.android".equals(pkg)&&!"com.twitter.android".equals(pkg)&&!"com.cdcraft.tomo.app".equals(pkg))throw new IllegalArgumentException("Unsupported app");
   if(titleId==null||inputId==null||!titleId.startsWith(pkg+":id/")||!inputId.startsWith(pkg+":id/"))throw new IllegalArgumentException("Invalid IDs");
   String title=new String(Base64.decode(args.getString("title64"),Base64.DEFAULT),StandardCharsets.UTF_8);
   String text=new String(Base64.decode(args.getString("text64"),Base64.DEFAULT),StandardCharsets.UTF_8);
   if(title.isEmpty()||text.isEmpty()||text.length()>240)throw new IllegalArgumentException("Invalid text");
   UiAutomation ui=getUiAutomation();
   AccessibilityNodeInfo root=checked(ui,pkg,titleId,title);
   AccessibilityNodeInfo input=unique(root,inputId);
   if(!input.isEditable()||!input.isEnabled()||input.isPassword()||!input.isVisibleToUser()||(input.getText()!=null&&input.getText().length()>0))throw new IllegalStateException("Input unavailable or not empty");
   Bundle value=new Bundle();value.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,text);
   if(!input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,value))throw new IllegalStateException("Input failed");
   Thread.sleep(500);
   if(!text.contentEquals(unique(checked(ui,pkg,titleId,title),inputId).getText()))throw new IllegalStateException("Input verification failed");
   if("1".equals(args.getString("send"))){
    String sendId=args.getString("sendId");
    if(sendId==null||!sendId.startsWith(pkg+":id/")||sendId.equals(inputId))throw new IllegalArgumentException("Invalid send ID");
    AccessibilityNodeInfo button=unique(checked(ui,pkg,titleId,title),sendId);
    if(!button.isClickable()||!button.isEnabled()||!button.isVisibleToUser())throw new IllegalStateException("Send unavailable");
    if(!button.performAction(AccessibilityNodeInfo.ACTION_CLICK))throw new IllegalStateException("Send action failed");
    Thread.sleep(1000);
    AccessibilityNodeInfo after=unique(checked(ui,pkg,titleId,title),inputId);
    if(after.getText()!=null&&after.getText().length()>0)throw new IllegalStateException("Send unconfirmed; do not retry");
    result.putString("stream","DNMS_SEND_CLICKED_INPUT_CLEARED");
   }else result.putString("stream","DNMS_INPUT_OK");
   finish(0,result);
  }catch(Exception e){result.putString("stream","DNMS_INPUT_FAILED: "+e.getMessage());finish(1,result);}
 }
}
