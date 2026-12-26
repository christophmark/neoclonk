#include <C4Include.h>
// Presentation only; updated with the browser touch-pad occlusion.
bool BrowserTouchControlsVisible = false;
bool BrowserTouchSplit = false;
#include <emscripten.h>
#include <sstream>
#include <string>
unsigned int PlanetRandomState = 1;
bool PlanetReady = false;
double PlanetBrowserZoom = 1.0;
int PlanetTouchX=0,PlanetTouchY=0,PlanetTouchW=0,PlanetTouchH=0;
int PlanetTouchLeft=0,PlanetTouchRight=0,PlanetTouchTop=0;
int PlanetTouchLeftCss=0,PlanetTouchRightCss=0,PlanetTouchTopCss=0;
extern "C" int PlanetResizeRender(int,int,int,int);
static std::string BrowserState;
static std::string JsonText(const char* value) {
  std::string out = "\"";
  for (const unsigned char *p = (const unsigned char*)value; p && *p; ++p) {
    if (*p == '"' || *p == '\\') out += '\\';
    if (*p >= 32 && *p < 127) out += char(*p);
    else out += '?';
  }
  return out + "\"";
}
static void ObjectJson(std::ostringstream &s, C4Object *o) {
  if (!o) { s << "null"; return; }
  s << "{\"number\":" << o->Number << ",\"x\":" << o->x << ",\"y\":" << o->y
    << ",\"action\":" << o->Action.Act << ",\"commandDirection\":" << o->Action.ComDir << ",\"energy\":" << o->Energy
    << ",\"rank\":" << (o->Info ? o->Info->Rank : -1)
    << ",\"experience\":" << (o->Info ? o->Info->Experience : 0)
    << ",\"canScale\":" << (o->GetPhysical()->CanScale ? "true" : "false")
    << ",\"canHangle\":" << (o->GetPhysical()->CanHangle ? "true" : "false") << "}";
}
static const char *PlanetFirstControlDesc(C4ScriptHost &script, int flag, const char *fmt, int baseOrder, bool *found = NULL) {
  for (int variant = 0; variant < 3; ++variant) {
    int order = baseOrder + 8 * variant;
    if (!(flag & (1 << order))) continue;
    if (found) *found = true;
    const char *desc = script.GetControlDesc(fmt, ComOrder(order));
    if (desc && *desc) return desc;
    return "";
  }
  if (found) *found = false;
  return NULL;
}
static void PlanetAppendSlotControls(std::ostringstream &s, C4ScriptHost &script, int flag, const char *fmt) {
  static const char *names[6] = {"left","right","up","down","throw","dig"};
  s << "{";
  bool first = true;
  for (int i = 0; i < 6; ++i) {
    bool has = false;
    const char *desc = PlanetFirstControlDesc(script, flag, fmt, i, &has);
    if (!has) continue;
    if (!first) s << ',';
    first = false;
    s << '"' << names[i] << "\":" << JsonText(desc ? desc : "");
  }
  s << "}";
}
extern "C" {
// Read the same compiled command metadata as the original action HUD. Never
// call scenario scripts here: UI polling must not change the simulation or RNG.
EMSCRIPTEN_KEEPALIVE const char *nc_browser_touch() {
  std::ostringstream s;
  C4Player *p=Game.Players.First;
  while(p && (!p->LocalControl || p->Eliminated))p=p->Next;
  if(!p){BrowserState="null";return BrowserState.c_str();}
  C4Object *o=p->Cursor;int crew=0;
  for(C4ObjectLink *l=p->Crew.First;l;l=l->Next)if(l->Obj && l->Obj->Status)++crew;
  const int proc = o ? o->GetProcedure() : -1;
  C4PhysicalInfo *phys = o ? o->GetPhysical() : NULL;
  C4Object *firstItem = o ? o->Contents.GetObject() : NULL;
  const int itemCount = o ? o->Contents.ObjectCount() : 0;
  bool itemActivatable = false;
  const char *itemActivateLabel = "";
  if (firstItem && firstItem->Status && firstItem->Def) {
    if (firstItem->Def->ActivationControlFlag) {
      itemActivatable = true;
      const char *d = firstItem->Def->Script.GetControlDesc(PSF_Activate, COM_Dig_D);
      if (d) itemActivateLabel = d;
    } else if (firstItem->id == C4ID_Linekit) {
      itemActivatable = true;
      itemActivateLabel = "Line";
    }
  }
  bool selfActivatable = false;
  const char *selfActivateLabel = "";
  if (o && o->Status && o->Def && o->Def->ActivationControlFlag) {
    selfActivatable = true;
    const char *d = o->Def->Script.GetControlDesc(PSF_Activate, COM_Dig_D);
    if (d) selfActivateLabel = d;
  }
  C4Object *enterObj = NULL, *buildObj = NULL, *grabObj = NULL, *chopObj = NULL, *lineObj = NULL;
  if (o && o->Status && !o->Contained) {
    if (proc == DFA_WALK || proc == DFA_SWIM) {
      DWORD ocf = OCF_Entrance;
      C4Object *t = Game.AtObject(o->x, o->y, ocf, o);
      if (t && (ocf & OCF_Entrance)) enterObj = t;
    }
    if (proc == DFA_WALK) {
      DWORD ocf = OCF_Construct;
      C4Object *t = Game.AtObject(o->x, o->y, ocf, o);
      if (t && (ocf & OCF_Construct)) buildObj = t;
      ocf = OCF_Grab;
      t = Game.AtObject(o->x, o->y, ocf, o);
      if (t && (ocf & OCF_Grab)) grabObj = t;
      if (phys && phys->CanChop) {
        ocf = OCF_Chop;
        t = Game.AtObject(o->x, o->y, ocf, o);
        if (t && (ocf & OCF_Chop)) chopObj = t;
      }
      if (phys && phys->CanConstruct && !firstItem) {
        ocf = OCF_LineConstruct;
        t = Game.AtObject(o->x, o->y, ocf, o);
        if (t && (ocf & OCF_LineConstruct)) lineObj = t;
      }
    }
  }
  s<<"{\"player\":"<<p->Number<<",\"cursor\":"<<(o?o->Number:0)
   <<",\"crewCount\":"<<crew<<",\"menu\":"<<((p->Menu.IsActive() || (o && o->Menu && o->Menu->IsActive()))?"true":"false")<<",\"digging\":"<<((proc==DFA_DIG)?"true":"false");
  C4Viewport *view=Game.GraphicsSystem.GetViewport(p->Number);
  s<<",\"frame\":"<<Game.FrameCounter<<",\"paused\":"<<(Game.Halt?"true":"false")
   <<",\"commandDirection\":"<<(o?o->Action.ComDir:0)<<",\"procedure\":"<<proc
   <<",\"facing\":"<<(o?o->Action.Dir:0)<<",\"lastCom\":"<<p->LastCom
   <<",\"digMaterial\":"<<((proc==DFA_DIG && o && o->Action.Data)?"true":"false")
   <<",\"canDig\":"<<((phys && phys->CanDig)?"true":"false")
   <<",\"contained\":"<<((o && o->Contained)?"true":"false")
   <<",\"itemCount\":"<<itemCount<<",\"itemName\":"<<JsonText(firstItem?firstItem->GetName():"")
   <<",\"itemActivatable\":"<<(itemActivatable?"true":"false")<<",\"itemActivate\":"<<JsonText(itemActivateLabel)
   <<",\"selfActivatable\":"<<(selfActivatable?"true":"false")<<",\"selfActivate\":"<<JsonText(selfActivateLabel)
   <<",\"canEnter\":"<<(enterObj?"true":"false")<<",\"enterName\":"<<JsonText(enterObj?enterObj->GetName():"")
   <<",\"canBuild\":"<<(buildObj?"true":"false")<<",\"buildName\":"<<JsonText(buildObj?buildObj->GetName():"")
   <<",\"canGrab\":"<<(grabObj?"true":"false")<<",\"grabName\":"<<JsonText(grabObj?grabObj->GetName():"")
   <<",\"canChop\":"<<(chopObj?"true":"false")<<",\"chopName\":"<<JsonText(chopObj?chopObj->GetName():"")
   <<",\"canLine\":"<<(lineObj?"true":"false")<<",\"push\":";
  if (o && o->Status && proc==DFA_PUSH && o->Action.Target && o->Action.Target->Status && o->Action.Target->Def) {
    C4Object *tgt = o->Action.Target;
    DWORD eocf = OCF_Entrance;
    bool pushEnter = !tgt->Def->NoPushEnter && Game.AtObject(tgt->x, tgt->y, eocf, tgt) && (eocf & OCF_Entrance);
    s<<"{\"name\":"<<JsonText(tgt->GetName())
     <<",\"canPut\":"<<((firstItem && (tgt->Def->GrabPutGet & C4D_Grab_Put))?"true":"false")
     <<",\"canGet\":"<<((!firstItem && tgt->Contents.ListIDCount(C4D_Get) && (tgt->Def->GrabPutGet & C4D_Grab_Get))?"true":"false")
     <<",\"canEnter\":"<<(pushEnter?"true":"false")<<",\"controls\":";
    PlanetAppendSlotControls(s, tgt->Def->Script, tgt->Def->ControlFlag, PSF_Control);
    s<<"}";
  } else s<<"null";
  s<<",\"container\":";
  if (o && o->Status && o->Contained && o->Contained->Status && o->Contained->Def) {
    C4Object *c = o->Contained;
    bool friendlyBase = ValidPlr(c->Base) && !Hostile(o->Owner, c->Base);
    bool hasItems = c->Contents.ListIDCount(C4D_Get) > 0;
    bool downOv = false, leftOv = false, rightOv = false;
    PlanetFirstControlDesc(c->Def->Script, c->Def->ContainedControlFlag, PSF_ContainedControl, 3, &downOv);
    PlanetFirstControlDesc(c->Def->Script, c->Def->ContainedControlFlag, PSF_ContainedControl, 0, &leftOv);
    PlanetFirstControlDesc(c->Def->Script, c->Def->ContainedControlFlag, PSF_ContainedControl, 1, &rightOv);
    bool downDouble = !!(c->Def->ContainedControlFlag & (1 << (3 + 16)));
    s<<"{\"name\":"<<JsonText(c->GetName())
     <<",\"canBuy\":"<<(friendlyBase?"true":"false")<<",\"canSell\":"<<(friendlyBase?"true":"false")
     <<",\"hasItems\":"<<(hasItems?"true":"false")
     <<",\"downOverride\":"<<(downOv?"true":"false")<<",\"downDouble\":"<<(downDouble?"true":"false")
     <<",\"leftOverride\":"<<(leftOv?"true":"false")<<",\"rightOverride\":"<<(rightOv?"true":"false")<<",\"controls\":";
    PlanetAppendSlotControls(s, c->Def->Script, c->Def->ContainedControlFlag, PSF_ContainedControl);
    s<<"}";
  } else s<<"null";
  s<<",\"aimValid\":"<<((o && !o->Contained && view)?"true":"false")
   <<",\"aimX\":"<<((o && view)?double(view->DrawX+o->x-view->ViewX)/Max(Config.Graphics.ResX,1):0.0)
   <<",\"aimY\":"<<((o && view)?double(view->DrawY+o->y-view->ViewY)/Max(Config.Graphics.ResY,1):0.0)<<",\"extras\":[";
  bool comma=false;
  if(o && o->Status && o->Def)for(int key=0;key<2;++key){
    bool started=false;
    for(int variant=0;variant<3;++variant){
      int order=6+key+8*variant;
      if(!(o->Def->ControlFlag & (1<<order)))continue;
      if(!started){if(comma)s<<',';comma=true;s<<"{\"control\":"<<(10+key)<<",\"variants\":[";started=true;}else s<<',';
      const char *desc=o->Def->Script.GetControlDesc(PSF_Control,ComOrder(order));
      s<<"{\"gesture\":"<<JsonText(variant==2?"double":variant==1?"single":"press")<<",\"label\":"<<JsonText(desc?desc:"")<<"}";
    }
    if(started)s<<"]}";
  }
  s<<"]}";BrowserState=s.str();return BrowserState.c_str();
}
EMSCRIPTEN_KEEPALIVE const char *nc_browser_state() {
  std::ostringstream s;
  s << "{\"engine\":\"planet-4.65\",\"ready\":" << (PlanetReady?"true":"false") << ",\"running\":" << (Game.Landscape.Width>0 ? "true":"false")
    << ",\"frame\":" << Game.FrameCounter << ",\"paused\":" << (Game.Halt?"true":"false")
    << ",\"gameOver\":" << (Game.GameOver?"true":"false") << ",\"scenario\":" << JsonText(Game.ScenarioFilename)
    << ",\"randomHold\":" << PlanetRandomState << ",\"randomCount\":" << RandomCount
    << ",\"landscape\":{\"width\":" << Game.Landscape.Width << ",\"height\":" << Game.Landscape.Height << "},\"players\":[";
  bool comma = false;
  for (C4Player *p=Game.Players.First;p;p=p->Next) {
    if (comma) s << ','; comma=true;
    s << "{\"number\":"<<p->Number<<",\"name\":"<<JsonText(p->Name)<<",\"local\":"<<(p->LocalControl?"true":"false")
      <<",\"eliminated\":"<<(p->Eliminated?"true":"false")<<",\"wealth\":"<<p->Wealth<<",\"lastCommand\":"<<p->LastCom<<",\"cursor\":";
    ObjectJson(s,p->Cursor);s<<",\"crew\":[";bool cc=false;
    for(C4ObjectLink*l=p->Crew.First;l;l=l->Next)if(l->Obj&&l->Obj->Status){if(cc)s<<',';cc=true;ObjectJson(s,l->Obj);}s<<"]}";
  }
  s << "],\"viewport\":{\"width\":"<<Config.Graphics.ResX<<",\"height\":"<<Config.Graphics.ResY<<",\"zoom\":"<<PlanetBrowserZoom<<"}}"; BrowserState=s.str();return BrowserState.c_str();
}
EMSCRIPTEN_KEEPALIVE int nc_browser_control(int player,int control,int pressed,int repeated) {
  if(control<0||control>=C4MaxKey)return -1;
  C4Player*p=Game.Players.Get(player);if(!p||!p->LocalControl||p->Eliminated)return -2;
  if(pressed)Game.LocalPlayerControl(player,Control2Com(control));
  return 1;
}
EMSCRIPTEN_KEEPALIVE int nc_browser_key(int key,int pressed,int modifiers,int repeated) {
  if(pressed)Game.KeyboardInput(key,modifiers&4);return 1;
}
EMSCRIPTEN_KEEPALIVE int nc_browser_pause(int paused) {Game.Halt=paused!=0;return 1;}
EMSCRIPTEN_KEEPALIVE int nc_browser_rng_seed(unsigned int seed) {FixedRandom(seed);return 1;}
EMSCRIPTEN_KEEPALIVE int nc_browser_rng_next(int range) {return Random(range);}
EMSCRIPTEN_KEEPALIVE const char *nc_planet_state() { return nc_browser_state(); }
EMSCRIPTEN_KEEPALIVE int nc_planet_control(int player,int control,int pressed,int repeated) { return nc_browser_control(player,control,pressed,repeated); }
EMSCRIPTEN_KEEPALIVE int nc_planet_pause(int paused) { return nc_browser_pause(paused); }
EMSCRIPTEN_KEEPALIVE int nc_planet_save() {
  if(Game.Landscape.Width<=0)return 0;
  const char *target="/data/BrowserSave.c4s";
  if(SEqualNoCase(Game.ScenarioFilename,target))return -1;
  if(FileExists(target)&&!EraseItem(target))return -2;
  if(!C4Group_CopyItem(Game.ScenarioFilename,target))return -3;
  C4Group output;
  if(!output.Open(target))return -4;
  if(!Game.Save(output,TRUE,FALSE)){output.Close();return -5;}
  output.Sort(C4FLS_Scenario);
  return output.Close()?1:-6;
}
EMSCRIPTEN_KEEPALIVE int nc_planet_exit() { Game.Halt=TRUE;PlanetReady=false;emscripten_cancel_main_loop();return 1; }

EMSCRIPTEN_KEEPALIVE int nc_planet_view(int width,int height,double zoom,int tx,int ty,int tw,int th) {
  if(width<100||height<100||width>4096||height>4096||!std::isfinite(zoom)||zoom<0.25||zoom>8)return -1;
  PlanetBrowserZoom=zoom;
  BrowserTouchControlsVisible = tw>0 && th>0;
  if(!BrowserTouchControlsVisible)BrowserTouchSplit=false;
  PlanetTouchX=int(tx/zoom);PlanetTouchY=int(ty/zoom);PlanetTouchW=int(tw/zoom);PlanetTouchH=int(th/zoom);
  if(BrowserTouchSplit){
    PlanetTouchLeft=int(PlanetTouchLeftCss/zoom);
    PlanetTouchRight=int(PlanetTouchRightCss/zoom);
    PlanetTouchTop=int(PlanetTouchTopCss/zoom);
  }
  return PlanetResizeRender(width,height,BoundBy(int(width/zoom),1,4096),BoundBy(int(height/zoom),1,4096));
}
EMSCRIPTEN_KEEPALIVE int nc_browser_touch_layout(int split,int leftEdge,int rightEdge,int topY) {
  BrowserTouchSplit = split!=0;
  PlanetTouchLeftCss=leftEdge;PlanetTouchRightCss=rightEdge;PlanetTouchTopCss=topY;
  double z=PlanetBrowserZoom>0?PlanetBrowserZoom:1.0;
  PlanetTouchLeft=int(leftEdge/z);PlanetTouchRight=int(rightEdge/z);PlanetTouchTop=int(topY/z);
  Game.GraphicsSystem.RecalculateViewports();
  return 1;
}
EMSCRIPTEN_KEEPALIVE int nc_planet_step(int ticks) {
  if(!PlanetReady||ticks<0||ticks>10000)return -1;
  BOOL halted=Game.Halt;Game.Halt=FALSE;
  int before=Game.FrameCounter;
  for(int i=0;i<ticks&&!Game.GameOver;++i){Game.GameGo=TRUE;Game.Execute();}
  Game.Halt=halted;Game.GraphicsSystem.Execute();return Game.FrameCounter-before;
}

}
