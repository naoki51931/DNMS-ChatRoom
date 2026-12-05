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
 private String selector(String s){return s!=null&&s.startsWith("desc64:")?"desc:"+new String(Base64.decode(s.substring(7),Base64.DEFAULT),StandardCharsets.UTF_8):s;}
 private AccessibilityNodeInfo unique(AccessibilityNodeInfo root,String id){
  List<AccessibilityNodeInfo> nodes=new java.util.ArrayList<>();
  if(id.startsWith("desc:")||id.startsWith("class:"))collect(root,id,nodes);else nodes=root.findAccessibilityNodeInfosByViewId(id);
  if(nodes.size()!=1)throw new IllegalStateException("Ambiguous or missing UI ID");
  return nodes.get(0);
 }
 private void collect(AccessibilityNodeInfo n,String id,List<AccessibilityNodeInfo> out){
  if(n==null)return;
  if(n.isVisibleToUser()&&(id.equals("desc:"+n.getContentDescription())||id.equals("class:"+n.getClassName())))out.add(n);
  for(int i=0;i<n.getChildCount();i++)collect(n.getChild(i),id,out);
 }
 private AccessibilityNodeInfo checked(UiAutomation ui,String pkg,String titleId,String title){
  AccessibilityNodeInfo root=null;
  for(int attempt=0;attempt<12;attempt++){
   root=ui.getRootInActiveWindow();
   if(root!=null&&pkg.equals(String.valueOf(root.getPackageName())))break;
   android.os.SystemClock.sleep(250);
  }
  if(root==null||!pkg.equals(String.valueOf(root.getPackageName())))throw new IllegalStateException("Wrong app: expected "+pkg+", active="+(root==null?"null":root.getPackageName()));
  AccessibilityNodeInfo heading=unique(root,titleId);
  if(!title.contentEquals(titleId.startsWith("desc:")?heading.getContentDescription():(heading.getText()==null?"":heading.getText())))throw new IllegalStateException("Wrong conversation");
  return root;
 }
 @Override public void onStart(){
  Bundle result=new Bundle();
  try{
   String pkg=args.getString("package"), titleId=selector(args.getString("titleId")), inputId=args.getString("inputId");
   if(!"jp.naver.line.android".equals(pkg)&&!"com.twitter.android".equals(pkg)&&!"com.cdcraft.tomo.app".equals(pkg))throw new IllegalArgumentException("Unsupported app");
   boolean tomo="com.cdcraft.tomo.app".equals(pkg), line="jp.naver.line.android".equals(pkg);
   if(titleId==null||inputId==null||!(tomo?titleId.startsWith("desc:")&&inputId.equals("class:android.widget.EditText"):titleId.startsWith(pkg+":id/")&&inputId.startsWith(pkg+":id/")))throw new IllegalArgumentException("Invalid IDs");
   String title=new String(Base64.decode(args.getString("title64"),Base64.DEFAULT),StandardCharsets.UTF_8);
   String text=new String(Base64.decode(args.getString("text64"),Base64.DEFAULT),StandardCharsets.UTF_8);
   if(title.isEmpty()||text.isEmpty()||text.length()>240)throw new IllegalArgumentException("Invalid text");
   UiAutomation ui=getUiAutomation();
   android.accessibilityservice.AccessibilityServiceInfo info=ui.getServiceInfo();
   info.flags |= android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS | android.accessibilityservice.AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
   ui.setServiceInfo(info);
   AccessibilityNodeInfo root=checked(ui,pkg,titleId,title);
   AccessibilityNodeInfo input=unique(root,inputId);
   if(!input.isEditable()||!input.isEnabled()||input.isPassword()||!input.isVisibleToUser()||(input.getText()!=null&&input.getText().length()>0&&!(android.os.Build.VERSION.SDK_INT>=26&&input.isShowingHintText())))throw new IllegalStateException("Input unavailable or not empty");
   if(tomo||line){
    if(!input.performAction(AccessibilityNodeInfo.ACTION_CLICK))throw new IllegalStateException("Input focus failed");
    android.os.SystemClock.sleep(700);
    input=unique(checked(ui,pkg,titleId,title),inputId);
    if(!input.isFocused())throw new IllegalStateException("Input not focused");
   }
   Bundle value=new Bundle();value.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,text);
   if(!input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,value))throw new IllegalStateException("Input failed");
   Thread.sleep(500);
   if(!text.contentEquals(unique(checked(ui,pkg,titleId,title),inputId).getText()))throw new IllegalStateException("Input verification failed");
   if("1".equals(args.getString("send"))){
    String sendId=selector(args.getString("sendId"));
    if(sendId==null||!(tomo?sendId.equals("desc:送信"):sendId.startsWith(pkg+":id/"))||sendId.equals(inputId))throw new IllegalArgumentException("Invalid send ID");
    AccessibilityNodeInfo button=unique(checked(ui,pkg,titleId,title),sendId);
    if(line&&!("送信".equals(String.valueOf(button.getContentDescription()))||"Send".equals(String.valueOf(button.getContentDescription()))||"送信 ボタン".equals(String.valueOf(button.getContentDescription()))))throw new IllegalStateException("LINE send button not confirmed: "+button.getContentDescription());
    if(!button.isClickable()||!button.isEnabled()||!button.isVisibleToUser())throw new IllegalStateException("Send unavailable");
    if(tomo){
     android.graphics.Rect bounds=new android.graphics.Rect();button.getBoundsInScreen(bounds);
     if(bounds.isEmpty())throw new IllegalStateException("Send bounds unavailable");
     long now=android.os.SystemClock.uptimeMillis();
     android.view.MotionEvent down=android.view.MotionEvent.obtain(now,now,android.view.MotionEvent.ACTION_DOWN,bounds.centerX(),bounds.centerY(),0);
     android.view.MotionEvent up=android.view.MotionEvent.obtain(now,now+80,android.view.MotionEvent.ACTION_UP,bounds.centerX(),bounds.centerY(),0);
     down.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);up.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
     try{if(!ui.injectInputEvent(down,true)||!ui.injectInputEvent(up,true))throw new IllegalStateException("Touch send unconfirmed; do not retry");}finally{down.recycle();up.recycle();}
    }else if(!button.performAction(AccessibilityNodeInfo.ACTION_CLICK))throw new IllegalStateException("Send action failed");
    boolean cleared=false;
    int remaining=-1;
    for(int attempt=0;attempt<10;attempt++){
     android.os.SystemClock.sleep(500);
     AccessibilityNodeInfo after=unique(checked(ui,pkg,titleId,title),inputId);
     CharSequence current=after.getText();
     remaining=current==null?0:current.length();
     if(remaining==0 || (android.os.Build.VERSION.SDK_INT>=26 && after.isShowingHintText())){cleared=true;break;}
    }
    if(!cleared)throw new IllegalStateException("Send click accepted but input not cleared after polling; remaining characters="+remaining+"; do not retry");
    result.putString("stream","DNMS_SEND_CLICKED_INPUT_CLEARED");
   }else result.putString("stream","DNMS_INPUT_OK");
   finish(0,result);
  }catch(Exception e){result.putString("stream","DNMS_INPUT_FAILED: "+e.getMessage());finish(1,result);}
 }
}
