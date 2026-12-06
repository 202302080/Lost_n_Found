import PostForm from '../../components/PostForm'

export default function CreatePost() {
  return <PostForm showBack backHref="/(dashboard)/actions" doneHref="/(dashboard)/my-posts" />
}
