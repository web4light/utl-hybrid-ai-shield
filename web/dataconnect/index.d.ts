import { ConnectorConfig, DataConnect, QueryRef, QueryPromise, ExecuteQueryOptions, MutationRef, MutationPromise } from 'firebase/data-connect';

export const connectorConfig: ConnectorConfig;

export type TimestampString = string;
export type UUIDString = string;
export type Int64String = string;
export type DateString = string;


export enum InferenceRoute {
  ROUTE_BLOCKED = "ROUTE_BLOCKED",
  ROUTE_ON_DEVICE_ONLY = "ROUTE_ON_DEVICE_ONLY",
  ROUTE_HYBRID_PREFER_LOCAL = "ROUTE_HYBRID_PREFER_LOCAL",
  ROUTE_CLOUD_FALLBACK = "ROUTE_CLOUD_FALLBACK",
};



export interface CreateFormTemplateData {
  formTemplate_insert: FormTemplate_Key;
}

export interface CreateFormTemplateVariables {
  title: string;
  sourceLanguage: string;
  targetLanguage: string;
  sha256Digest: string;
  inferenceRoute: InferenceRoute;
  isPiiProtected: boolean;
}

export interface DeleteMyFormTemplateData {
  formTemplate_delete?: FormTemplate_Key | null;
}

export interface DeleteMyFormTemplateVariables {
  id: UUIDString;
}

export interface FormTemplate_Key {
  id: UUIDString;
  __typename?: 'FormTemplate_Key';
}

export interface GetMyFormTemplateData {
  formTemplate?: {
    id: UUIDString;
    title: string;
    sourceLanguage: string;
    targetLanguage: string;
    sha256Digest: string;
    inferenceRoute: InferenceRoute;
    isPiiProtected: boolean;
    createdAt: TimestampString;
    updatedAt: TimestampString;
  } & FormTemplate_Key;
}

export interface GetMyFormTemplateVariables {
  id: UUIDString;
}

export interface GetMyProfileData {
  user?: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    publicKeySha256?: string | null;
    createdAt: TimestampString;
  } & User_Key;
}

export interface ListMyFormTemplatesData {
  formTemplates: ({
    id: UUIDString;
    title: string;
    sourceLanguage: string;
    targetLanguage: string;
    sha256Digest: string;
    inferenceRoute: InferenceRoute;
    isPiiProtected: boolean;
    createdAt: TimestampString;
    updatedAt: TimestampString;
  } & FormTemplate_Key)[];
}

export interface ListPublicLanguagePacksData {
  publicLanguagePacks: ({
    id: UUIDString;
    code: string;
    name: string;
    modelVersion: string;
    supportsOnDevice: boolean;
    updatedAt: TimestampString;
  } & PublicLanguagePack_Key)[];
}

export interface PublicLanguagePack_Key {
  id: UUIDString;
  __typename?: 'PublicLanguagePack_Key';
}

export interface UpsertMyProfileData {
  user_upsert: User_Key;
}

export interface UpsertMyProfileVariables {
  email?: string | null;
  displayName?: string | null;
  publicKeySha256?: string | null;
}

export interface User_Key {
  uid: string;
  __typename?: 'User_Key';
}

interface UpsertMyProfileRef {
  /* Allow users to create refs without passing in DataConnect */
  (vars?: UpsertMyProfileVariables): MutationRef<UpsertMyProfileData, UpsertMyProfileVariables>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect, vars?: UpsertMyProfileVariables): MutationRef<UpsertMyProfileData, UpsertMyProfileVariables>;
  operationName: string;
}
export const upsertMyProfileRef: UpsertMyProfileRef;

export function upsertMyProfile(vars?: UpsertMyProfileVariables): MutationPromise<UpsertMyProfileData, UpsertMyProfileVariables>;
export function upsertMyProfile(dc: DataConnect, vars?: UpsertMyProfileVariables): MutationPromise<UpsertMyProfileData, UpsertMyProfileVariables>;

interface CreateFormTemplateRef {
  /* Allow users to create refs without passing in DataConnect */
  (vars: CreateFormTemplateVariables): MutationRef<CreateFormTemplateData, CreateFormTemplateVariables>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect, vars: CreateFormTemplateVariables): MutationRef<CreateFormTemplateData, CreateFormTemplateVariables>;
  operationName: string;
}
export const createFormTemplateRef: CreateFormTemplateRef;

export function createFormTemplate(vars: CreateFormTemplateVariables): MutationPromise<CreateFormTemplateData, CreateFormTemplateVariables>;
export function createFormTemplate(dc: DataConnect, vars: CreateFormTemplateVariables): MutationPromise<CreateFormTemplateData, CreateFormTemplateVariables>;

interface DeleteMyFormTemplateRef {
  /* Allow users to create refs without passing in DataConnect */
  (vars: DeleteMyFormTemplateVariables): MutationRef<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect, vars: DeleteMyFormTemplateVariables): MutationRef<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;
  operationName: string;
}
export const deleteMyFormTemplateRef: DeleteMyFormTemplateRef;

export function deleteMyFormTemplate(vars: DeleteMyFormTemplateVariables): MutationPromise<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;
export function deleteMyFormTemplate(dc: DataConnect, vars: DeleteMyFormTemplateVariables): MutationPromise<DeleteMyFormTemplateData, DeleteMyFormTemplateVariables>;

interface ListPublicLanguagePacksRef {
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<ListPublicLanguagePacksData, undefined>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect): QueryRef<ListPublicLanguagePacksData, undefined>;
  operationName: string;
}
export const listPublicLanguagePacksRef: ListPublicLanguagePacksRef;

export function listPublicLanguagePacks(options?: ExecuteQueryOptions): QueryPromise<ListPublicLanguagePacksData, undefined>;
export function listPublicLanguagePacks(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<ListPublicLanguagePacksData, undefined>;

interface ListMyFormTemplatesRef {
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<ListMyFormTemplatesData, undefined>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect): QueryRef<ListMyFormTemplatesData, undefined>;
  operationName: string;
}
export const listMyFormTemplatesRef: ListMyFormTemplatesRef;

export function listMyFormTemplates(options?: ExecuteQueryOptions): QueryPromise<ListMyFormTemplatesData, undefined>;
export function listMyFormTemplates(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<ListMyFormTemplatesData, undefined>;

interface GetMyFormTemplateRef {
  /* Allow users to create refs without passing in DataConnect */
  (vars: GetMyFormTemplateVariables): QueryRef<GetMyFormTemplateData, GetMyFormTemplateVariables>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect, vars: GetMyFormTemplateVariables): QueryRef<GetMyFormTemplateData, GetMyFormTemplateVariables>;
  operationName: string;
}
export const getMyFormTemplateRef: GetMyFormTemplateRef;

export function getMyFormTemplate(vars: GetMyFormTemplateVariables, options?: ExecuteQueryOptions): QueryPromise<GetMyFormTemplateData, GetMyFormTemplateVariables>;
export function getMyFormTemplate(dc: DataConnect, vars: GetMyFormTemplateVariables, options?: ExecuteQueryOptions): QueryPromise<GetMyFormTemplateData, GetMyFormTemplateVariables>;

interface GetMyProfileRef {
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<GetMyProfileData, undefined>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect): QueryRef<GetMyProfileData, undefined>;
  operationName: string;
}
export const getMyProfileRef: GetMyProfileRef;

export function getMyProfile(options?: ExecuteQueryOptions): QueryPromise<GetMyProfileData, undefined>;
export function getMyProfile(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<GetMyProfileData, undefined>;

