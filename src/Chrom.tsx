import Signal from './SignalReview'
export default function Chrom({ files }: { files: File[] }) {
  return <Signal files={files} ir={false} />
}
