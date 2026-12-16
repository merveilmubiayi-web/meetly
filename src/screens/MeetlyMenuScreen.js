import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, View, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { appCache } from '../utils/cache';
import { useAuth } from '../contexts/AuthContext';
import { BackIcon } from '../components/icons';

const C = { bg:'#0a0a0c', card:'#141418', line:'rgba(255,255,255,0.08)', text:'#fff', muted:'#9292a1', accent:'#ffffff', danger:'#ff5a62' };
const TITLES = {
  MeetlyWallet:'Portefeuille Meetly Coins', MeetlyVerification:'Badge de vérification',
  MeetlyPrivacy:'Confidentialité et sécurité', MeetlyBlockedUsers:'Utilisateurs bloqués',
  MeetlyProfileVisibility:'Visibilité du profil', MeetlyContentManagement:'Gestion du contenu',
  MeetlyModeration:'Mes publications', MeetlyCommentPermissions:'Autorisations des commentaires',
  MeetlySaved:'Publications enregistrées', MeetlyLikesHistory:'Historique des mentions J’aime',
  MeetlySettings:'Paramètres du compte', MeetlyStorage:'Libérer de l’espace',
  MeetlyDataSaver:'Économiseur de données', MeetlyPrivacyPolicy:'Politique de confidentialité',
  MeetlyHelp:'Centre d’aide', MeetlyProfile:'Mon profil',
};
function Row({label, detail, right, onPress, danger=false}) {
  return <Pressable onPress={onPress} style={s.row}><View style={{flex:1}}><Text style={[s.rowTitle,danger&&{color:C.danger}]}>{label}</Text>{detail ? <Text style={s.muted}>{detail}</Text> : null}</View>{right || (onPress ? <Text style={s.arrow}>›</Text> : null)}</Pressable>;
}
function Card({children}) { return <View style={s.card}>{children}</View>; }
function Notice({children}) { return <Text style={s.notice}>{children}</Text>; }

export default function MeetlyMenuScreen({navigation, route}) {
  const { user } = useAuth();
  const page = route?.name || 'MeetlySettings';
  const [loading,setLoading]=useState(true);
  const [profile,setProfile]=useState(null);
  const [blocked,setBlocked]=useState([]);
  const [saved,setSaved]=useState([]);
  const [likes,setLikes]=useState([]);
  const [posts,setPosts]=useState([]);
  const [email,setEmail]=useState('');
  const [region,setRegion]=useState('');
  const [currentPassword,setCurrentPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [saving,setSaving]=useState(false);
  const [dataSaver,setDataSaver]=useState(false);
  const [ghost,setGhost]=useState(false);
  const settingsSection = route?.params?.section || 'email';
  const [localPreferences,setLocalPreferences] = useState({boostFriends:true,showNewPostsFirst:true,reduceSponsored:false,likes:true,comments:true,newFollowers:true,liveFriends:true});

  const load = useCallback(async()=>{
    if(!user?.id){setLoading(false);return;}
    setLoading(true);
    try {
      const [{data:p},{data:u}] = await Promise.all([
        supabase.from('profiles').select('*').eq('id',user.id).maybeSingle(),
        supabase.auth.getUser()
      ]);
      setProfile(p||null); setEmail(u?.user?.email||''); setRegion(p?.region||'');
      const localSaver=await AsyncStorage.getItem('meetly:data-saver'); setDataSaver(localSaver==='true');
      const localGhost=await AsyncStorage.getItem('meetly:ghost-mode'); setGhost(localGhost==='true');
      const storedPrefs=await AsyncStorage.getItem('meetly:settings-preferences'); if(storedPrefs) setLocalPreferences(p=>({...p,...JSON.parse(storedPrefs)}));
      if(page==='MeetlyBlockedUsers'){
        const {data}=await supabase.from('user_blocks').select('blocked_id, users!user_blocks_blocked_id_fkey(id,display_name,username,avatar_url)').eq('blocker_id',user.id);
        setBlocked(data||[]);
      }
      if(page==='MeetlySaved'){
        const {data}=await supabase.from('post_bookmarks').select('created_at, posts(id,text,author_id,created_at,post_media(url,media_type))').eq('user_id',user.id).order('created_at',{ascending:false});
        setSaved(data||[]);
      }
      if(page==='MeetlyLikesHistory'){
        const {data}=await supabase.from('post_reactions').select('created_at, posts(id,text,author_id,created_at)').eq('user_id',user.id).order('created_at',{ascending:false});
        setLikes(data||[]);
      }
      if(page==='MeetlyModeration'){
        const {data}=await supabase.from('posts').select('id,text,created_at,deleted_at').eq('author_id',user.id).order('created_at',{ascending:false});
        setPosts(data||[]);
      }
    } catch(e){ console.warn('Meetly menu load:',e?.message||e); }
    finally{setLoading(false);}
  },[user?.id,page]);
  useEffect(()=>{load();},[load]);

  const alert=(title,message)=>Alert.alert(title,message);
  const saveRegion=async()=>{
    setSaving(true); const {error}=await supabase.from('profiles').upsert({id:user.id,region:region.trim()},{onConflict:'id'});
    setSaving(false); alert(error?'Erreur':'Enregistré',error?.message||'Ta région a été mise à jour.');
  };
  const updateEmail=async()=>{
    if(!email.trim()) return alert('Email requis','Saisis une adresse valide.');
    if(!currentPassword) return alert('Confirmation requise','Saisis ton mot de passe actuel.');
    setSaving(true);
    try{
      const {error:reauthError}=await supabase.auth.signInWithPassword({email:user.email,password:currentPassword});
      if(reauthError) throw reauthError;
      const {error}=await supabase.auth.updateUser({email:email.trim().toLowerCase()});
      if(error) throw error;
      alert('Demande envoyée','Supabase peut demander une confirmation sur la nouvelle adresse.');
      setCurrentPassword('');
    }catch(e){alert('Erreur',e.message||'Modification impossible.');}
    finally{setSaving(false);}
  };
  const updatePassword=async()=>{
    if(!currentPassword||!newPassword||!confirmPassword) return alert('Champs manquants','Complète les trois champs.');
    if(newPassword.length<8) return alert('Mot de passe trop court','Utilise au moins 8 caractères.');
    if(newPassword!==confirmPassword) return alert('Confirmation incorrecte','Les mots de passe ne correspondent pas.');
    setSaving(true);
    try{
      const {error:reauthError}=await supabase.auth.signInWithPassword({email:user.email,password:currentPassword});
      if(reauthError) throw reauthError;
      const {error}=await supabase.auth.updateUser({password:newPassword}); if(error) throw error;
      setCurrentPassword('');setNewPassword('');setConfirmPassword('');alert('Mot de passe modifié','Ton mot de passe a été mis à jour.');
    }catch(e){alert('Erreur',e.message||'Modification impossible.');}
    finally{setSaving(false);}
  };
  const setVisibility=async(value)=>{
    setProfile(p=>({...p,is_public:value}));
    const {error}=await supabase.from('profiles').update({is_public:value}).eq('id',user.id);
    if(error){setProfile(p=>({...p,is_public:!value}));alert('Erreur',error.message);}
  };
  const removeBlock=async(id)=>{
    const {error}=await supabase.from('user_blocks').delete().eq('blocker_id',user.id).eq('blocked_id',id);
    if(error) return alert('Erreur',error.message);
    setBlocked(items=>items.filter(x=>x.blocked_id!==id));
  };
  const removeBookmark=async(id)=>{
    const {error}=await supabase.from('post_bookmarks').delete().eq('user_id',user.id).eq('post_id',id);
    if(error) return alert('Erreur',error.message);
    setSaved(items=>items.filter(x=>x.posts?.id!==id));
  };
  const removeLike=async(id)=>{
    const {error}=await supabase.from('post_reactions').delete().eq('user_id',user.id).eq('post_id',id).eq('type','LIKE');
    if(error) return alert('Erreur',error.message);
    setLikes(items=>items.filter(x=>x.posts?.id!==id));
  };
  const restorePost=async(id)=>{
    const {error}=await supabase.from('posts').update({deleted_at:null}).eq('id',id).eq('author_id',user.id);
    if(error) return alert('Erreur',error.message);
    setPosts(items=>items.map(x=>x.id===id?{...x,deleted_at:null}:x));
  };
  const deletePost=async(id)=>{
    Alert.alert('Supprimer la publication','Cette publication sera masquée du fil.',[
      {text:'Annuler',style:'cancel'},
      {text:'Supprimer',style:'destructive',onPress:async()=>{const {error}=await supabase.from('posts').update({deleted_at:new Date().toISOString()}).eq('id',id).eq('author_id',user.id);if(error)alert('Erreur',error.message);else setPosts(items=>items.map(x=>x.id===id?{...x,deleted_at:new Date().toISOString()}:x));}}
    ]);
  };
  const clearCache=async()=>{
    appCache.clear();
    alert('Nettoyage terminé','Le cache temporaire en mémoire a été vidé. La session et les données du compte sont conservées.');
  };
  const toggleLocal=async(key,value,setter)=>{setter(value);await AsyncStorage.setItem(key,String(value));};
  const togglePreference=async(key)=>{const next={...localPreferences,[key]:!localPreferences[key]};setLocalPreferences(next);await AsyncStorage.setItem('meetly:settings-preferences',JSON.stringify(next));};

  const title=TITLES[page]||'MEETLY';
  const isLoading=loading;
  const body=()=>{
    if(isLoading) return <View style={s.center}><ActivityIndicator color={C.accent}/></View>;

    switch(page){
      case 'MeetlyWallet': return <><Card><Text style={s.big}>Meetly Coins</Text><Text style={s.muted}>Le portefeuille est préparé, mais aucun registre de solde ou de transactions n’est encore connecté à ton compte.</Text><View style={s.pill}><Text style={s.pillText}>Paiements non activés</Text></View></Card><Notice>Aucun solde fictif n’est affiché. Les achats, transferts et historiques seront activés après la mise en place du service de portefeuille.</Notice></>;
      case 'MeetlyVerification': return <><Card><Text style={s.big}>{profile?.is_verified?'Compte vérifié':'Compte non vérifié'}</Text><Text style={s.muted}>Le statut affiché provient directement du profil MEETLY.</Text></Card><Notice>La demande de badge nécessite un processus de vérification et une table de demandes qui ne sont pas encore disponibles. Aucun badge ne sera attribué automatiquement.</Notice></>;
      case 'MeetlyPrivacy': return <><Card><Row label="Profil public" detail="Autoriser les autres membres à consulter ton profil." right={<Switch value={profile?.is_public!==false} onValueChange={setVisibility} trackColor={{true:C.accent,false:'#333'}}/>}/><Row label="Mode fantôme" detail="Préférence enregistrée sur cet appareil uniquement." right={<Switch value={ghost} onValueChange={v=>toggleLocal('meetly:ghost-mode',v,setGhost)} trackColor={{true:C.accent,false:'#333'}}/>}/><Row label="Utilisateurs bloqués" onPress={()=>navigation.navigate('MeetlyBlockedUsers')}/><Row label="Visibilité du profil" onPress={()=>navigation.navigate('MeetlyProfileVisibility')}/></Card><Notice>La visibilité publique est enregistrée sur ton profil. Le mode fantôme reste local : il ne masque pas encore ta présence auprès des autres membres.</Notice></>;
      case 'MeetlyBlockedUsers': return <Card>{blocked.length?blocked.map(item=><Row key={item.blocked_id} label={item.users?.display_name||item.users?.username||'Membre'} detail="Compte bloqué" right={<Pressable onPress={()=>removeBlock(item.blocked_id)}><Text style={s.action}>Débloquer</Text></Pressable>}/>):<Notice>Aucun utilisateur bloqué.</Notice>}</Card>;
      case 'MeetlyProfileVisibility': return <Card><Row label="Profil public" detail="Tout membre peut consulter ton profil." right={<Switch value={profile?.is_public!==false} onValueChange={setVisibility} trackColor={{true:C.accent,false:'#333'}}/>}/><Notice>Ce réglage met à jour le champ de visibilité du profil dans la base MEETLY.</Notice></Card>;
      case 'MeetlyContentManagement': return <Card><Row label="Mes publications" onPress={()=>navigation.navigate('MeetlyModeration')}/><Row label="Commentaires" onPress={()=>navigation.navigate('MeetlyCommentPermissions')}/><Row label="Publications enregistrées" onPress={()=>navigation.navigate('MeetlySaved')}/><Row label="Historique des J’aime" onPress={()=>navigation.navigate('MeetlyLikesHistory')}/></Card>;
      case 'MeetlyModeration': return <Card>{posts.length?posts.map(p=><View key={p.id} style={s.item}><Text style={s.rowTitle} numberOfLines={3}>{p.text||'Publication sans texte'}</Text><Text style={s.muted}>{p.deleted_at?'Masquée':'Visible'} · {new Date(p.created_at).toLocaleDateString()}</Text><View style={s.actions}>{p.deleted_at?<Pressable onPress={()=>restorePost(p.id)}><Text style={s.action}>Restaurer</Text></Pressable>:<Pressable onPress={()=>deletePost(p.id)}><Text style={s.danger}>Masquer</Text></Pressable>}</View></View>):<Notice>Aucune publication trouvée.</Notice>}</Card>;
      case 'MeetlyCommentPermissions': return <><Card><Text style={s.big}>Autorisations des commentaires</Text><Text style={s.muted}>Les règles par publication ne sont pas encore configurées dans la base actuelle. Aucun réglage non sauvegardé ne sera présenté comme actif.</Text></Card><Notice>Cette page sera reliée dès que les règles de commentaires seront définies côté données.</Notice></>;
      case 'MeetlySaved': return <Card>{saved.length?saved.map(item=><View key={item.posts?.id||item.created_at} style={s.item}><Text style={s.rowTitle}>{item.posts?.text||'Publication enregistrée'}</Text><Text style={s.muted}>{item.posts?.created_at?new Date(item.posts.created_at).toLocaleDateString():''}</Text><Pressable onPress={()=>removeBookmark(item.posts?.id)}><Text style={s.action}>Retirer des enregistrements</Text></Pressable></View>):<Notice>Aucune publication enregistrée.</Notice>}</Card>;
      case 'MeetlyLikesHistory': return <Card>{likes.length?likes.map(item=><View key={item.posts?.id||item.created_at} style={s.item}><Text style={s.rowTitle}>{item.posts?.text||'Publication aimée'}</Text><Text style={s.muted}>{new Date(item.created_at).toLocaleDateString()}</Text><Pressable onPress={()=>removeLike(item.posts?.id)}><Text style={s.action}>Retirer mon J’aime</Text></Pressable></View>):<Notice>Aucun J’aime enregistré.</Notice>}</Card>;
      case 'MeetlySettings': return <>
        <Card>
          <Text style={s.section}>Adresse e-mail</Text>
          <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Adresse e-mail" placeholderTextColor={C.muted} style={s.input}/>
          <TextInput value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry placeholder="Mot de passe actuel (confirmation)" placeholderTextColor={C.muted} style={s.input}/>
          <Pressable style={s.button} onPress={updateEmail} disabled={saving}><Text style={s.buttonText}>{saving?'Enregistrement…':'Mettre à jour l’e-mail'}</Text></Pressable>
          <View style={s.separator}/>
          <Text style={s.section}>Région / Pays</Text>
          <TextInput value={region} onChangeText={setRegion} placeholder="Ex. : République démocratique du Congo" placeholderTextColor={C.muted} style={s.input}/>
          <Pressable style={s.button} onPress={saveRegion} disabled={saving}><Text style={s.buttonText}>Enregistrer la région</Text></Pressable>
        </Card>
        <Card>
          <Text style={s.section}>Changer le mot de passe</Text>
          <TextInput value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry placeholder="Mot de passe actuel" placeholderTextColor={C.muted} style={s.input}/>
          <TextInput value={newPassword} onChangeText={setNewPassword} secureTextEntry placeholder="Nouveau mot de passe" placeholderTextColor={C.muted} style={s.input}/>
          <TextInput value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry placeholder="Confirmer le nouveau mot de passe" placeholderTextColor={C.muted} style={s.input}/>
          <Pressable style={s.button} onPress={updatePassword} disabled={saving}><Text style={s.buttonText}>{saving?'Mise à jour…':'Modifier le mot de passe'}</Text></Pressable>
        </Card>
        <Card>
          <Text style={s.section}>Préférences de l’algorithme</Text>
          <Row label="Prioriser les publications des amis" right={<Switch value={localPreferences.boostFriends} onValueChange={()=>togglePreference('boostFriends')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.boostFriends?'#111111':'#eeeeee'}/>}/>
          <Row label="Afficher les nouvelles publications en premier" right={<Switch value={localPreferences.showNewPostsFirst} onValueChange={()=>togglePreference('showNewPostsFirst')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.showNewPostsFirst?'#111111':'#eeeeee'}/>}/>
          <Row label="Réduire le contenu sponsorisé" right={<Switch value={localPreferences.reduceSponsored} onValueChange={()=>togglePreference('reduceSponsored')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.reduceSponsored?'#111111':'#eeeeee'}/>}/>
          <Notice>Ces préférences sont enregistrées sur cet appareil. Elles ne modifient pas encore le classement du fil côté serveur.</Notice>
        </Card>
        <Card>
          <Text style={s.section}>Gestion des notifications</Text>
          <Row label="Mentions J’aime" right={<Switch value={localPreferences.likes} onValueChange={()=>togglePreference('likes')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.likes?'#111111':'#eeeeee'}/>}/>
          <Row label="Commentaires" right={<Switch value={localPreferences.comments} onValueChange={()=>togglePreference('comments')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.comments?'#111111':'#eeeeee'}/>}/>
          <Row label="Nouveaux abonnés" right={<Switch value={localPreferences.newFollowers} onValueChange={()=>togglePreference('newFollowers')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.newFollowers?'#111111':'#eeeeee'}/>}/>
          <Row label="Amis en direct" right={<Switch value={localPreferences.liveFriends} onValueChange={()=>togglePreference('liveFriends')} trackColor={{true:'#ffffff',false:'#333'}} thumbColor={localPreferences.liveFriends?'#111111':'#eeeeee'}/>}/>
          <Notice>Les préférences sont conservées localement. Le service de notifications doit encore les appliquer aux événements envoyés par le serveur.</Notice>
        </Card>
      </>;
      case 'MeetlyStorage': return <Card><Text style={s.big}>Nettoyage du cache</Text><Text style={s.muted}>Supprime uniquement les clés temporaires locales identifiées comme appartenant au cache Meetly. La connexion et les données du compte sont conservées.</Text><Pressable style={s.button} onPress={clearCache}><Text style={s.buttonText}>Libérer l’espace</Text></Pressable></Card>;
      case 'MeetlyDataSaver': return <Card><Row label="Économiseur de données" detail="Préférence mémorisée sur cet appareil." right={<Switch value={dataSaver} onValueChange={v=>toggleLocal('meetly:data-saver',v,setDataSaver)} trackColor={{true:C.accent,false:'#333'}}/>}/><Notice>Le réglage est mémorisé localement. La réduction automatique des médias sera raccordée au chargement des images et vidéos.</Notice></Card>;
      case 'MeetlyPrivacyPolicy': return <Card><Text style={s.big}>Ta vie privée compte.</Text><Text style={s.paragraph}>MEETLY utilise les informations de compte, de profil et les contenus que tu publies pour faire fonctionner les fonctions sociales que tu utilises. Les paramètres de visibilité te permettent de contrôler l’accès à ton profil.</Text><Text style={s.paragraph}>Tes données de compte sont hébergées dans les services configurés par MEETLY. Ne partage jamais ton mot de passe. Les actions de blocage et de visibilité sont liées à ton compte.</Text><Text style={s.muted}>Cette notice dans l’application est un résumé informatif et ne remplace pas encore les conditions juridiques complètes de MEETLY.</Text></Card>;
      case 'MeetlyHelp': return <Card><Text style={s.big}>Centre d’aide</Text><Text style={s.muted}>Pour le moment, aucune table de tickets support n’est disponible dans le schéma connecté. Ton message ne sera donc pas envoyé vers une destination fictive.</Text><Text style={s.paragraph}>Tu peux décrire le problème et le transmettre à l’équipe via le canal de support officiel communiqué par MEETLY.</Text></Card>;
      case 'MeetlyProfile': return <Card><Text style={s.big}>{profile?.name||'Mon profil'}</Text><Text style={s.muted}>Profil connecté à ton compte MEETLY.</Text><Row label="Modifier les paramètres du compte" onPress={()=>navigation.navigate('MeetlySettings')}/><Row label="Visibilité du profil" onPress={()=>navigation.navigate('MeetlyProfileVisibility')}/></Card>;
      default:return <Card><Notice>Cette page n’est pas encore configurée.</Notice></Card>;
    }
  };

  return <SafeAreaView style={s.safe}><StatusBar barStyle="light-content" backgroundColor={C.bg}/><View style={s.header}><Pressable onPress={()=>navigation.goBack()} style={s.back}><BackIcon size={23} color="#fff"/></Pressable><Text style={s.brand}>MEETLY</Text><View style={{width:40}}/></View><ScrollView
      style={s.scroll}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={true}
      scrollEventThrottle={16}
      decelerationRate="normal"
      nestedScrollEnabled
      bounces={true}
      alwaysBounceVertical={true}
      overScrollMode="always"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    ><Text style={s.pageTitle}>{title}</Text>{body()}</ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:C.bg},scroll:{flex:1,minHeight:0},header:{height:58,paddingHorizontal:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:C.line},back:{width:40,height:40,justifyContent:'center'},brand:{color:C.text,fontSize:20,fontWeight:'900',letterSpacing:1.2},content:{flexGrow:1,padding:16,paddingBottom:48},pageTitle:{color:C.text,fontSize:24,fontWeight:'800',marginBottom:18},card:{backgroundColor:C.card,borderRadius:16,padding:16,marginBottom:14,borderWidth:1,borderColor:C.line},big:{color:C.text,fontSize:18,fontWeight:'800',marginBottom:8},section:{color:C.text,fontWeight:'700',fontSize:15,marginBottom:10},muted:{color:C.muted,fontSize:13,lineHeight:19,marginTop:4},notice:{color:C.muted,fontSize:13,lineHeight:20,paddingVertical:8},row:{minHeight:58,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:C.line,paddingVertical:10},rowTitle:{color:C.text,fontSize:14,fontWeight:'600'},arrow:{color:C.muted,fontSize:25,paddingLeft:12},pill:{alignSelf:'flex-start',backgroundColor:'rgba(255,255,255,0.12)',paddingHorizontal:10,paddingVertical:6,borderRadius:20,marginTop:12},pillText:{color:'#ffffff',fontSize:12,fontWeight:'700'},item:{paddingVertical:12,borderBottomWidth:1,borderBottomColor:C.line},actions:{flexDirection:'row',justifyContent:'flex-end',marginTop:10},action:{color:'#ffffff',fontWeight:'700',fontSize:13},danger:{color:C.danger,fontWeight:'700',fontSize:13},input:{backgroundColor:C.bg,color:C.text,borderRadius:10,borderWidth:1,borderColor:C.line,paddingHorizontal:12,paddingVertical:12,marginBottom:10},button:{backgroundColor:'#ffffff',borderWidth:1,borderColor:'#ffffff',paddingVertical:13,borderRadius:11,alignItems:'center',marginTop:4},buttonText:{color:'#0a0a0c',fontWeight:'800'},separator:{height:1,backgroundColor:C.line,marginVertical:18},paragraph:{color:'#d4d4dc',fontSize:14,lineHeight:22,marginTop:10},center:{padding:40,alignItems:'center'}
});